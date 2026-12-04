"""Timestamps are stored as local-time text, e.g. 2026-11-21 14:05:00."""
from datetime import datetime, timedelta

FMT = "%Y-%m-%d %H:%M:%S"


def ts(dt):
    return dt.strftime(FMT)


def parse(s):
    return datetime.strptime(s, FMT)


def now_local():
    return datetime.now().replace(microsecond=0)


def day_start(dt):
    return datetime.combine(dt.date(), datetime.min.time())


def week_start(dt):
    return day_start(dt) - timedelta(days=dt.weekday())


def end_of_day(dt):
    return day_start(dt) + timedelta(hours=23, minutes=59, seconds=59)
