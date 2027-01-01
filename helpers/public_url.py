"""Shared transport limits for employer links opened by the local browser."""
import re
from urllib.parse import urlsplit


def public_application(link):
    """Can the board hand this public HTTPS link to the browser?"""
    if (not isinstance(link, str) or not link.startswith('https://') or len(link) > 8192
            or re.search(r'[\s\\\x00-\x1f\x7f]', link)):
        return False
    try:
        parts = urlsplit(link)
        host = parts.hostname
        if (not host or len(host) > 253 or parts.username is not None or parts.password is not None
                or parts.port not in (None, 443) or parts.netloc.lower() not in (host, host + ':443')):
            return False
    except ValueError:
        return False
    return bool(re.fullmatch(r'(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?[.])+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})', host)
                and not re.search(r'(?:^|[.])(?:localhost|local|internal|home[.]arpa)$', host))
