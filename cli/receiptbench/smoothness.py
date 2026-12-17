"""Passive loopback SSE observer and smoothness percentile aggregation for bundle/2.

Wraps the pinned upstream sparklab harness without modifying a single byte of its
requests, responses, or signed CSV outputs. Records per-chunk inter-token latency
(itl_chunk_*), mean/p95 time between tokens (tbt_ms_*), burst_ratio, TTFT p95/p99,
and separates malformed SSE lines from benign ':' keep-alive comments.
"""
import http.client
import json
import math
import re
import ssl
import statistics
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from .metrics import finite_number
from .pins import WORKLOADS

BUFFERED_SSE_BURST_THRESHOLD = 8.0
_MAX_REQ_BODY_BYTES = 64 * 1024 * 1024
MAX_SSE_LINE_BYTES = 1024 * 1024
_HEX_CHUNK_RE = re.compile(rb"^[0-9a-fA-F]{1,16}$")
_HOP_BY_HOP = frozenset({
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailers", "transfer-encoding", "upgrade",
})


def percentile(values, p):
    """Deterministic R-7 linear-interpolated percentile, or None for empty inputs."""
    clean = sorted(float(v) for v in values if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v))
    if not clean:
        return None
    if len(clean) == 1:
        return clean[0]
    k = (len(clean) - 1) * (float(p) / 100.0)
    lo = math.floor(k)
    hi = math.ceil(k)
    if lo == hi:
        return clean[lo]
    return clean[lo] + (clean[hi] - clean[lo]) * (k - lo)


def _r3(val):
    return round(float(val), 3) if val is not None and math.isfinite(val) else None


def _r4(val):
    return round(float(val), 4) if val is not None and math.isfinite(val) else None


def classify_sse_line(raw_line):
    """Classify one SSE line into (kind, payload_dict_or_none).

    Benign ':' keep-alive comments, blank separators, SSE control fields
    (event:, id:, retry:), and [DONE] are strictly separated from malformed lines.
    """
    if isinstance(raw_line, (bytes, bytearray)):
        text = raw_line.decode("utf-8", errors="replace")
    else:
        text = str(raw_line)
    line = text.rstrip("\r\n")
    stripped = line.strip()
    if not stripped:
        return "blank", None
    if line.startswith(":"):
        return "keepalive", None
    if line.startswith(("event:", "id:", "retry:")):
        return "meta", None
    if line.startswith("data:"):
        data_str = line[5:].strip()
        if data_str == "[DONE]":
            return "done", None
        try:
            obj = json.loads(data_str)
        except (ValueError, RecursionError):
            return "malformed", None
        if not isinstance(obj, dict):
            return "malformed", None
        return "data", obj
    return "malformed", None


def has_token_delta(chunk):
    """Return True when a parsed SSE JSON chunk carries a non-empty token delta."""
    choices = chunk.get("choices")
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        return False
    delta = choices[0].get("delta")
    if not isinstance(delta, dict):
        return False
    for key in ("content", "reasoning_content", "reasoning"):
        val = delta.get(key)
        if isinstance(val, str) and val:
            return True
    tc = delta.get("tool_calls")
    return isinstance(tc, list) and len(tc) > 0


def summarize_stream_records(records):
    """Summarize a list of per-stream timing dicts for one (workload, concurrency, repeat)."""
    ttfts = []
    itls = []
    tbts = []
    malformed = 0
    keepalive = 0
    truncated = 0
    errors = 0
    ok_streams = 0
    for rec in records:
        malformed += int(rec.get("malformed_sse_lines") or 0)
        keepalive += int(rec.get("keepalive_sse_lines") or 0)
        if rec.get("truncated"):
            truncated += 1
        if rec.get("error"):
            errors += 1
            continue
        ok_streams += 1
        ttft = rec.get("ttft_ms")
        if ttft is not None and math.isfinite(ttft) and ttft >= 0:
            ttfts.append(ttft)
        for d in rec.get("itl_deltas_ms") or ():
            if math.isfinite(d) and d >= 0:
                itls.append(d)
        tbt = rec.get("tbt_ms_mean")
        if tbt is not None and math.isfinite(tbt) and tbt > 0:
            tbts.append(tbt)

    itl_p50 = _r3(percentile(itls, 50))
    tbt_mean = _r3(statistics.mean(tbts)) if tbts else None
    burst = _r4(itl_p50 / tbt_mean) if (itl_p50 is not None and tbt_mean is not None and tbt_mean > 0) else None
    return {
        "streams": ok_streams,
        "ttft_p50_ms": _r3(percentile(ttfts, 50)),
        "ttft_p95_ms": _r3(percentile(ttfts, 95)),
        "ttft_p99_ms": _r3(percentile(ttfts, 99)),
        "itl_chunk_p50_ms": itl_p50,
        "itl_chunk_p95_ms": _r3(percentile(itls, 95)),
        "itl_chunk_p99_ms": _r3(percentile(itls, 99)),
        "itl_chunk_max_ms": _r3(max(itls)) if itls else None,
        "tbt_ms_mean": tbt_mean,
        "tbt_ms_p95": _r3(percentile(tbts, 95)),
        "burst_ratio": burst,
        "malformed_sse_lines": malformed,
        "keepalive_sse_lines": keepalive,
        "truncated_streams": truncated,
        "requests_err": errors,
    }


def _med(items, key):
    vals = [
        float(it[key])
        for it in items
        if isinstance(it.get(key), (int, float)) and not isinstance(it.get(key), bool) and math.isfinite(it[key])
    ]
    return _r3(statistics.median(vals)) if vals else None


def recompute_group_stats(repeats):
    """Compute group-level medians from signed per-repeat smoothness entries."""
    itl_p50 = _med(repeats, "itl_chunk_p50_ms")
    tbt_mean = _med(repeats, "tbt_ms_mean")
    burst = _r4(itl_p50 / tbt_mean) if (itl_p50 is not None and tbt_mean is not None and tbt_mean > 0) else None
    return {
        "ttft_p50_ms": _med(repeats, "ttft_p50_ms"),
        "ttft_p95_ms": _med(repeats, "ttft_p95_ms"),
        "ttft_p99_ms": _med(repeats, "ttft_p99_ms"),
        "itl_chunk_p50_ms": itl_p50,
        "itl_chunk_p95_ms": _med(repeats, "itl_chunk_p95_ms"),
        "itl_chunk_p99_ms": _med(repeats, "itl_chunk_p99_ms"),
        "itl_chunk_max_ms": _med(repeats, "itl_chunk_max_ms"),
        "tbt_ms_mean": tbt_mean,
        "tbt_ms_p95": _med(repeats, "tbt_ms_p95"),
        "burst_ratio": burst,
    }


def recompute_smoothness_summary(groups):
    """Recompute the aggregate v0.8 smoothness summary strictly from signed group entries.

    Shared by SmoothnessObserverProxy.summarize() and validate.py so validation cannot drift.
    """
    by_key = {
        (g.get("workload"), g.get("concurrency")): g
        for g in (groups or ())
        if isinstance(g, dict) and isinstance(g.get("workload"), str) and type(g.get("concurrency")) is int
    }

    def _pair_mean(c, field):
        d = by_key.get(("draftable", c), {}).get(field)
        a = by_key.get(("adversarial", c), {}).get(field)
        if all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in (d, a)):
            return (float(d) + float(a)) / 2.0
        return None

    c4_ttft = _pair_mean(4, "ttft_p95_ms")
    c8_ttft = _pair_mean(8, "ttft_p95_ms")
    ttft_p95_c4_c8 = _r3((c4_ttft + c8_ttft) / 2.0) if (c4_ttft is not None and c8_ttft is not None) else None
    itl_c1_p99 = _r3(_pair_mean(1, "itl_chunk_p99_ms"))
    itl_c8_p95 = _r3(_pair_mean(8, "itl_chunk_p95_ms"))

    all_reps = [r for g in groups if isinstance(g, dict) for r in (g.get("repeats") or ()) if isinstance(r, dict)]
    itl_p50 = _med(groups, "itl_chunk_p50_ms")
    tbt_mean = _med(groups, "tbt_ms_mean")
    burst = _r4(itl_p50 / tbt_mean) if (itl_p50 is not None and tbt_mean is not None and tbt_mean > 0) else None
    max_vals = [
        float(g["itl_chunk_max_ms"])
        for g in groups
        if isinstance(g, dict)
        and isinstance(g.get("itl_chunk_max_ms"), (int, float))
        and not isinstance(g.get("itl_chunk_max_ms"), bool)
        and math.isfinite(g["itl_chunk_max_ms"])
    ]
    def _nonneg_int(val):
        return val if type(val) is int and val >= 0 else 0

    return {
        "ttft_p95_c4_c8_ms": ttft_p95_c4_c8,
        "itl_chunk_p99_c1_ms": itl_c1_p99,
        "itl_chunk_p95_c8_ms": itl_c8_p95,
        "ttft_p95_ms": _med(groups, "ttft_p95_ms"),
        "ttft_p99_ms": _med(groups, "ttft_p99_ms"),
        "itl_chunk_p50_ms": itl_p50,
        "itl_chunk_p95_ms": _med(groups, "itl_chunk_p95_ms"),
        "itl_chunk_p99_ms": _med(groups, "itl_chunk_p99_ms"),
        "itl_chunk_max_ms": _r3(max(max_vals)) if max_vals else None,
        "tbt_ms_mean": tbt_mean,
        "tbt_ms_p95": _med(groups, "tbt_ms_p95"),
        "burst_ratio": burst,
        "buffered_sse": bool(burst is not None and burst >= BUFFERED_SSE_BURST_THRESHOLD),
        "malformed_sse_lines": sum(_nonneg_int(r.get("malformed_sse_lines")) for r in all_reps),
        "keepalive_sse_lines": sum(_nonneg_int(r.get("keepalive_sse_lines")) for r in all_reps),
        "truncated_streams": sum(_nonneg_int(r.get("truncated_streams")) for r in all_reps),
        "requests_err": sum(_nonneg_int(r.get("requests_err")) for r in all_reps),
    }


def _read_request_body(handler):
    cl = handler.headers.get("Content-Length")
    if cl is not None:
        try:
            n = int(cl)
        except ValueError:
            return b""
        if n <= 0:
            return b""
        if n > _MAX_REQ_BODY_BYTES:
            raise ValueError("request body exceeds limit")
        return handler.rfile.read(n)
    if (handler.headers.get("Transfer-Encoding") or "").lower() == "chunked":
        buf = bytearray()
        while True:
            size_line = handler.rfile.readline(64)
            if not size_line:
                break
            size_token = size_line.split(b";", 1)[0].strip()
            if not _HEX_CHUNK_RE.fullmatch(size_token):
                raise ValueError("invalid chunked transfer size")
            size = int(size_token, 16)
            if size == 0:
                handler.rfile.readline(64)
                break
            if len(buf) + size > _MAX_REQ_BODY_BYTES:
                raise ValueError("request body exceeds limit")
            buf.extend(handler.rfile.read(size))
            handler.rfile.read(2)
        return bytes(buf)
    return b""


class _LoopbackThreadingServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class SmoothnessObserverProxy:
    """Transparent 127.0.0.1 HTTP/HTTPS forwarding proxy that times SSE chunks passively."""

    def __init__(self, upstream_base_url, warmup_seconds=0.0, timeout=120):
        parsed = urlparse(upstream_base_url.rstrip("/"))
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            raise ValueError("invalid upstream base URL for smoothness observer")
        if "@" in (parsed.netloc or ""):
            raise ValueError("upstream base URL must not contain credentials")
        self._scheme = parsed.scheme
        self._host = parsed.hostname
        self._port = parsed.port or (443 if parsed.scheme == "https" else 80)
        host_disp = f"[{self._host}]" if ":" in self._host else self._host
        self._host_header = f"{host_disp}:{parsed.port}" if parsed.port else host_disp
        self._base_path = parsed.path.rstrip("/")
        self._warmup_seconds = max(0.0, float(warmup_seconds))
        self._timeout = float(timeout)
        self._lock = threading.Lock()
        self._ctx = ("", 0, 0)
        self._attempt_id = 0
        self._phase_started = time.monotonic()
        # attempts[workload][attempt_id][(concurrency, repeat)] = [record, ...]
        self._attempts = {}
        self._committed = {}
        self._server = None
        self._thread = None
        self.base_url = None

    def start(self):
        proxy = self

        class _Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format, *args):
                return

            def _forward(self):
                proxy._handle_request(self)

            do_GET = _forward
            do_POST = _forward
            do_HEAD = _forward

        self._server = _LoopbackThreadingServer(("127.0.0.1", 0), _Handler)
        port = self._server.server_address[1]
        self.base_url = f"http://127.0.0.1:{port}{self._base_path}"
        self._thread = threading.Thread(target=self._server.serve_forever, kwargs={"poll_interval": 0.1}, daemon=True)
        self._thread.start()
        return self

    def stop(self):
        if self._server is not None:
            try:
                self._server.shutdown()
            except Exception:
                pass
            try:
                self._server.server_close()
            except Exception:
                pass
            self._server = None
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None

    def __enter__(self):
        return self.start()

    def __exit__(self, *exc):
        self.stop()
        return False

    def begin_attempt(self, workload, attempt_id=0):
        with self._lock:
            wl = str(workload)
            self._attempt_id = attempt_id
            # Reset to pre-marker context so requests before the first workload header never bleed across workloads.
            self._ctx = (wl, 0, 0)
            self._phase_started = time.monotonic()
            self._attempts.setdefault(wl, {})[attempt_id] = {}
            self._committed.setdefault(wl, attempt_id)

    def commit_attempt(self, workload, attempt_id):
        with self._lock:
            wl = str(workload)
            self._committed[wl] = attempt_id
            wl_map = self._attempts.get(wl)
            if isinstance(wl_map, dict) and attempt_id in wl_map:
                self._attempts[wl] = {attempt_id: wl_map[attempt_id]}

    def set_context(self, workload, concurrency, repeat, *, warmup_seconds=None):
        with self._lock:
            self._ctx = (str(workload), int(concurrency), int(repeat))
            self._phase_started = time.monotonic()
            if warmup_seconds is not None:
                self._warmup_seconds = max(0.0, float(warmup_seconds))

    def _record(self, workload, attempt_id, concurrency, repeat, is_warmup, rec):
        if is_warmup or not workload or concurrency <= 0 or repeat <= 0:
            return
        with self._lock:
            wl_map = self._attempts.setdefault(workload, {})
            att_map = wl_map.setdefault(attempt_id, {})
            self._committed.setdefault(workload, attempt_id)
            att_map.setdefault((concurrency, repeat), []).append(rec)

    def has_samples(self):
        with self._lock:
            for wl, att_id in self._committed.items():
                buckets = self._attempts.get(wl, {}).get(att_id, {})
                if any(buckets.values()):
                    return True
            return False

    def _open_upstream(self):
        if self._scheme == "https":
            return http.client.HTTPSConnection(
                self._host, self._port, timeout=self._timeout, context=ssl.create_default_context()
            )
        return http.client.HTTPConnection(self._host, self._port, timeout=self._timeout)

    def _handle_request(self, handler):
        is_chat = handler.command == "POST" and handler.path.split("?", 1)[0].rstrip("/").endswith("/chat/completions")
        with self._lock:
            wl, conc, rep = self._ctx
            att_id = self._attempt_id
            now0 = time.monotonic()
            is_warmup = (now0 - self._phase_started) < self._warmup_seconds
        try:
            body = _read_request_body(handler)
        except ValueError:
            handler.close_connection = True
            handler.send_response(413)
            handler.send_header("Content-Length", "0")
            handler.send_header("Connection", "close")
            handler.end_headers()
            return

        out_headers = {"Host": self._host_header}
        for k, v in handler.headers.items():
            kl = k.lower()
            if kl in _HOP_BY_HOP or kl == "host" or kl == "content-length":
                continue
            if is_chat and kl == "accept-encoding":
                continue
            out_headers[k] = v
        if is_chat:
            out_headers["Accept-Encoding"] = "identity"
        if body:
            out_headers["Content-Length"] = str(len(body))
        out_headers["Connection"] = "close"

        conn = None
        req_t0 = time.monotonic()
        headers_sent = False
        is_sse = False
        recorded = False
        tok_times = []
        malformed = 0
        keepalive = 0
        client_closed = False
        try:
            conn = self._open_upstream()
            conn.request(handler.command, handler.path, body=body if body else None, headers=out_headers)
            resp = conn.getresponse()
            ctype = (resp.getheader("Content-Type") or "").lower()
            cl = resp.getheader("Content-Length")
            cenc = (resp.getheader("Content-Encoding") or "").strip().lower()
            compressed = bool(cenc) and cenc != "identity"
            is_sse = is_chat and resp.status == 200 and not compressed and (
                "text/event-stream" in ctype or (not ctype and cl is None)
            )

            if not is_sse:
                data = resp.read()
                if is_chat and resp.status >= 400:
                    self._record(wl, att_id, conc, rep, is_warmup, {"error": True})
                    recorded = True
                headers_sent = True
                handler.close_connection = True
                handler.send_response(resp.status, resp.reason)
                for k, v in resp.getheaders():
                    kl = k.lower()
                    if kl in _HOP_BY_HOP or kl == "content-length":
                        continue
                    handler.send_header(k, v)
                handler.send_header("Content-Length", str(len(data)))
                handler.send_header("Connection", "close")
                handler.end_headers()
                if data:
                    handler.wfile.write(data)
                handler.wfile.flush()
                return

            headers_sent = True
            handler.close_connection = True
            handler.send_response(resp.status, resp.reason)
            for k, v in resp.getheaders():
                kl = k.lower()
                if kl in _HOP_BY_HOP or kl == "content-length":
                    continue
                handler.send_header(k, v)
            handler.send_header("Transfer-Encoding", "chunked")
            handler.send_header("Connection", "close")
            handler.end_headers()

            completion_tokens = None
            saw_done = False
            saw_finish = False

            while True:
                raw = resp.readline(MAX_SSE_LINE_BYTES + 1)
                if not raw:
                    break
                if len(raw) > MAX_SSE_LINE_BYTES:
                    malformed += 1
                    raise ValueError("SSE line exceeds 1 MiB cap")
                ts = time.monotonic()
                kind, obj = classify_sse_line(raw)
                if kind == "keepalive":
                    keepalive += 1
                elif kind == "malformed":
                    malformed += 1
                elif kind == "done":
                    saw_done = True
                elif kind == "data" and obj is not None:
                    usage = obj.get("usage")
                    if isinstance(usage, dict):
                        ct = usage.get("completion_tokens")
                        if type(ct) is int and ct > 0:
                            completion_tokens = ct
                    choices = obj.get("choices")
                    if isinstance(choices, list) and choices and isinstance(choices[0], dict):
                        if choices[0].get("finish_reason") is not None:
                            saw_finish = True
                    if has_token_delta(obj):
                        tok_times.append(ts)
                if not client_closed:
                    try:
                        handler.wfile.write(f"{len(raw):x}\r\n".encode("ascii"))
                        handler.wfile.write(raw)
                        handler.wfile.write(b"\r\n")
                        handler.wfile.flush()
                    except OSError:
                        client_closed = True
                        break

            truncated = (not client_closed) and (not saw_done) and (not saw_finish)
            if tok_times:
                ttft_ms = (tok_times[0] - req_t0) * 1000.0
                deltas = [(b - a) * 1000.0 for a, b in zip(tok_times, tok_times[1:])]
                tbt_mean = None
                if len(tok_times) >= 2 and completion_tokens is not None and completion_tokens > 1:
                    span_ms = (tok_times[-1] - tok_times[0]) * 1000.0
                    if span_ms > 0:
                        tbt_mean = span_ms / (completion_tokens - 1)
                self._record(wl, att_id, conc, rep, is_warmup, {
                    "error": False,
                    "ttft_ms": ttft_ms,
                    "itl_deltas_ms": deltas,
                    "tbt_ms_mean": tbt_mean,
                    "malformed_sse_lines": malformed,
                    "keepalive_sse_lines": keepalive,
                    "truncated": truncated,
                })
                recorded = True
            elif not client_closed:
                self._record(wl, att_id, conc, rep, is_warmup, {
                    "error": True,
                    "malformed_sse_lines": malformed,
                    "keepalive_sse_lines": keepalive,
                    "truncated": truncated,
                })
                recorded = True

            if not client_closed:
                try:
                    handler.wfile.write(b"0\r\n\r\n")
                    handler.wfile.flush()
                except OSError:
                    client_closed = True
        except Exception:
            handler.close_connection = True
            if is_chat and not recorded:
                if headers_sent and is_sse:
                    self._record(wl, att_id, conc, rep, is_warmup, {
                        "error": True,
                        "truncated": True,
                        "malformed_sse_lines": malformed,
                        "keepalive_sse_lines": keepalive,
                        "token_chunks": len(tok_times),
                    })
                else:
                    self._record(wl, att_id, conc, rep, is_warmup, {"error": True})
            if not headers_sent:
                try:
                    handler.send_response(502)
                    handler.send_header("Content-Length", "0")
                    handler.send_header("Connection", "close")
                    handler.end_headers()
                except OSError:
                    pass
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass

    def summarize(self, csv_rows=None):
        """Build the probes/smoothness.json payload from committed observer attempts."""
        with self._lock:
            grouped = {}
            for wl, att_id in self._committed.items():
                buckets = self._attempts.get(wl, {}).get(att_id, {})
                for (conc, rep), recs in buckets.items():
                    if not recs:
                        continue
                    grouped.setdefault((wl, conc), {})[rep] = list(recs)

        if not grouped:
            return summarize_from_csv(csv_rows, reason="no SSE streams observed")

        ordered_keys = sorted(
            grouped.keys(),
            key=lambda k: (WORKLOADS.index(k[0]) if k[0] in WORKLOADS else 99, k[0], k[1]),
        )
        groups = []
        for wl, conc in ordered_keys:
            rep_entries = []
            for rep in sorted(grouped[(wl, conc)]):
                entry = {"repeat": rep, **summarize_stream_records(grouped[(wl, conc)][rep])}
                rep_entries.append(entry)
            g_stats = recompute_group_stats(rep_entries)
            groups.append({
                "workload": wl,
                "concurrency": conc,
                "repeats": rep_entries,
                **g_stats,
            })

        summary = recompute_smoothness_summary(groups)
        return {
            "schema_version": 1,
            "available": True,
            "status": "measured",
            "source": "sse_observer",
            "buffered_sse_threshold": BUFFERED_SSE_BURST_THRESHOLD,
            "groups": groups,
            "summary": summary,
        }


def summarize_from_csv(csv_rows, reason=None, status="unavailable"):
    """Fallback summary using SparkLab CSV ttft_p95_ms when the SSE observer is unavailable.

    Never fabricates itl_chunk_*, tbt_ms_*, burst_ratio, or malformed_sse_lines separation.
    """
    rows = list(csv_rows or ())
    by_key = {}
    has_p95 = False
    for r in rows:
        wl = (r.get("workload") or "").strip()
        c = int(finite_number(r.get("concurrency")) or 0)
        rep = int(finite_number(r.get("repeat")) or 0)
        p95 = finite_number(r.get("ttft_p95_ms"))
        p50 = finite_number(r.get("ttft_p50_ms"))
        if p95 is not None and p95 >= 0:
            has_p95 = True
        if wl and c > 0 and rep > 0:
            by_key.setdefault((wl, c), []).append({
                "repeat": rep,
                "streams": int(finite_number(r.get("requests_ok")) or 0),
                "ttft_p50_ms": _r3(p50) if p50 is not None and p50 >= 0 else None,
                "ttft_p95_ms": _r3(p95) if p95 is not None and p95 >= 0 else None,
                "ttft_p99_ms": None,
                "itl_chunk_p50_ms": None,
                "itl_chunk_p95_ms": None,
                "itl_chunk_p99_ms": None,
                "itl_chunk_max_ms": None,
                "tbt_ms_mean": None,
                "tbt_ms_p95": None,
                "burst_ratio": None,
                "malformed_sse_lines": 0,
                "keepalive_sse_lines": 0,
                "truncated_streams": int(finite_number(r.get("truncated_streams")) or 0),
                "requests_err": int(finite_number(r.get("requests_err")) or 0),
            })

    if not has_p95:
        return {
            "schema_version": 1,
            "available": False,
            "status": status,
            "source": "none",
            "buffered_sse_threshold": BUFFERED_SSE_BURST_THRESHOLD,
            "skipped_reason": reason or "SSE observer unavailable",
            "groups": [],
            "summary": None,
        }

    ordered_keys = sorted(
        by_key.keys(),
        key=lambda k: (WORKLOADS.index(k[0]) if k[0] in WORKLOADS else 99, k[0], k[1]),
    )
    groups = []
    for wl, c in ordered_keys:
        reps = sorted(by_key[(wl, c)], key=lambda x: x["repeat"])
        groups.append({"workload": wl, "concurrency": c, "repeats": reps, **recompute_group_stats(reps)})
    return {
        "schema_version": 1,
        "available": True,
        "status": "csv_only",
        "source": "sparklab_csv",
        "buffered_sse_threshold": BUFFERED_SSE_BURST_THRESHOLD,
        "skipped_reason": reason,
        "groups": groups,
        "summary": recompute_smoothness_summary(groups),
    }
