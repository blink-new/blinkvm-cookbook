import re


def slugify(title: str) -> str:
    """Turn a title into a lowercase URL slug."""
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
