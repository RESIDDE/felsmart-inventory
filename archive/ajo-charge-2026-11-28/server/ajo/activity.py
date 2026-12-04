"""Activity log: one line for everything that happens on the platform, for the Reports page.

The web server sets who is acting for each request (staff name or driver name); rules that run on
their own (Free Days, overdue tabs, rewards) are logged as "System".
"""
import contextvars

from .timeutil import ts

_actor = contextvars.ContextVar("ajo_actor", default="System")


def set_actor(name):
    """Set who is acting for the rest of this request. Returns a token for reset_actor()."""
    return _actor.set(name or "System")


def reset_actor(token):
    _actor.reset(token)


def log(con, at, action, summary, ref_type=None, ref_id=None, actor=None):
    con.execute("INSERT INTO activity (at, actor, action, summary, ref_type, ref_id) VALUES (?,?,?,?,?,?)",
                (ts(at), actor or _actor.get(), action, summary, ref_type, ref_id))


def naira(n):
    return "₦{:,}".format(n or 0)
