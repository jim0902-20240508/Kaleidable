from urllib.parse import urlsplit

LOCAL_HOSTS = frozenset({'127.0.0.1', 'localhost', '[::1]', '::1'})


def host_name(value: str) -> str:
    try:
        return (urlsplit(f'//{value}').hostname or '').lower()
    except ValueError:
        return ''


def rejection_reason(headers) -> str | None:
    content_type = (headers.get('Content-Type') or '').split(';')[0].strip().lower()
    if content_type != 'application/json':
        return 'content_type'
    host = headers.get('Host') or ''
    if host_name(host) not in LOCAL_HOSTS:
        return 'host'
    origin = headers.get('Origin')
    if origin is None:
        return None
    try:
        parsed = urlsplit(origin)
    except ValueError:
        return 'origin'
    if parsed.scheme != 'http' or parsed.netloc.lower() != host.lower():
        return 'origin'
    return None
