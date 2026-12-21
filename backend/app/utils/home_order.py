"""The order a signed-in user chose for the movable sections of Home.

Stored as a JSON list of section ids on the user's row; NULL means automatic. The same ids, in the
same default order, are RANKED_MODULES in frontend/src/utils/homeModules.js.
"""
HOME_SECTIONS = ('games', 'favourites', 'nextGame', 'leaders', 'reportCard')


def normalize_home_order(value):
    """`value` when it lists every section exactly once, else None (automatic)."""
    if not isinstance(value, list) or not all(isinstance(section, str) for section in value):
        return None
    return value if sorted(value) == sorted(HOME_SECTIONS) else None
