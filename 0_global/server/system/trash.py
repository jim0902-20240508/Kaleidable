def send_to_recycle_bin(path: str) -> bool:
    try:
        from send2trash import send2trash
        send2trash(path)
    except (ImportError, OSError):
        return False
    return True
