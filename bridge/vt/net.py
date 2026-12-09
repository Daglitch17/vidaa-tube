"""HTTP towards YouTube and the other services (standard library only).

Two kinds of request:
  * request(): a whole reply in memory (InnerTube JSON, RSS, SponsorBlock), gzip undone.
  * open_stream(): a reply read piece by piece (the video the TV is watching), headers kept.
"""

import gzip
import urllib.error
import urllib.request
import zlib

MAX_REPLY_BYTES = 8 * 1024 * 1024  # as Playtube: an InnerTube reply is never larger


class Response(object):
    def __init__(self, status, headers, body):
        self.status = status
        self.headers = headers  # lower-case names
        self.body = body

    def ok(self):
        return 200 <= self.status < 300

    def text(self):
        return self.body.decode("utf-8", "replace")


class NetworkError(Exception):
    """No answer at all (DNS, connection, timeout)."""


def _lower_headers(message):
    return dict((k.lower(), v) for k, v in message.items())


def _decode(body, encoding):
    encoding = (encoding or "").lower()
    if encoding == "gzip":
        return gzip.decompress(body)
    if encoding == "deflate":
        try:
            return zlib.decompress(body)
        except zlib.error:
            return zlib.decompress(body, -zlib.MAX_WBITS)
    return body


class _NoRaise(urllib.request.HTTPErrorProcessor):
    """Hand 4xx/5xx replies back like any other (YouTube's refusals carry a body worth reading)."""

    def http_response(self, request, response):
        return response

    https_response = http_response


class Upstream(object):
    """The real network."""

    def __init__(self, timeout=20.0):
        self.timeout = timeout
        self._opener = urllib.request.build_opener(_NoRaise())

    def request(self, method, url, headers=None, body=None, timeout=None, max_bytes=MAX_REPLY_BYTES):
        headers = dict(headers or {})
        headers.setdefault("Accept-Encoding", "gzip")
        data = body.encode("utf-8") if isinstance(body, str) else body
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with self._opener.open(req, timeout=timeout or self.timeout) as reply:
                raw = reply.read(max_bytes + 1)
                hdrs = _lower_headers(reply.headers)
                status = reply.status
        except urllib.error.HTTPError as err:  # pragma: no cover - _NoRaise hands them back
            raw = err.read(max_bytes + 1)
            hdrs = _lower_headers(err.headers)
            status = err.code
        except Exception as err:  # URLError, socket.timeout, ssl errors...
            raise NetworkError(str(err))
        if len(raw) > max_bytes:
            raise NetworkError("reply larger than %d bytes" % max_bytes)
        return Response(status, hdrs, _decode(raw, hdrs.get("content-encoding")))

    def open_stream(self, url, headers=None, timeout=None):
        """Returns (status, headers, readable). The caller closes readable."""
        req = urllib.request.Request(url, headers=dict(headers or {}), method="GET")
        try:
            reply = self._opener.open(req, timeout=timeout or self.timeout)
        except Exception as err:
            raise NetworkError(str(err))
        return reply.status, _lower_headers(reply.headers), reply
