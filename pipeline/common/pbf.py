"""Small reader for .osm.pbf files: tagged areas with their outlines, numpy and the standard library only.

Three passes over the file: relations (multipolygons), ways (closed ones and relation members), nodes
(only the ones the kept ways need). Enough for polygon layers; no osmium needed.
"""
from __future__ import annotations

import struct
import zlib
from dataclasses import dataclass

import numpy as np


def fields(buf: bytes):
    """(field number, wire type, value) of one protobuf message."""
    i, n = 0, len(buf)

    def varint():
        nonlocal i
        v = shift = 0
        while True:
            b = buf[i]
            i += 1
            v |= (b & 127) << shift
            if b < 128:
                return v
            shift += 7

    while i < n:
        key = varint()
        wt = key & 7
        if wt == 0:
            yield key >> 3, 0, varint()
        elif wt == 2:
            ln = varint()
            yield key >> 3, 2, buf[i:i + ln]
            i += ln
        elif wt in (1, 5):
            ln = 8 if wt == 1 else 4
            yield key >> 3, wt, buf[i:i + ln]
            i += ln
        else:
            raise ValueError(f"unsupported wire type {wt}")


def varints(buf: bytes) -> np.ndarray:
    """A packed list of varints as uint64."""
    a = np.frombuffer(buf, np.uint8)
    if not len(a):
        return np.zeros(0, np.uint64)
    end = np.flatnonzero(a < 128)
    start = np.concatenate([[0], end[:-1] + 1])
    shift = (np.arange(len(a)) - np.repeat(start, end - start + 1)).astype(np.uint64) * np.uint64(7)
    return np.add.reduceat((a & 127).astype(np.uint64) << shift, start)


def deltas(buf: bytes) -> np.ndarray:
    """A packed list of zigzag deltas as running sums."""
    v = varints(buf)
    return np.cumsum((v >> np.uint64(1)).astype(np.int64) ^ -(v & np.uint64(1)).astype(np.int64))


def blocks(path):
    """Decompressed OSMData blocks of the file."""
    with open(path, "rb") as f:
        while head := f.read(4):
            h = {n: v for n, _, v in fields(f.read(struct.unpack(">I", head)[0]))}
            blob = {n: v for n, _, v in fields(f.read(h[3]))}
            if h[1] != b"OSMData":
                continue
            if 1 not in blob and 3 not in blob:
                raise ValueError("compression of this file is not supported")
            yield blob[1] if 1 in blob else zlib.decompress(blob[3])


def groups(path, want: int):
    """(string table, block fields, element) for every element of one kind: 2 dense nodes, 3 ways, 4 relations."""
    for block in blocks(path):
        st, grp, meta = [], [], {17: 100, 19: 0, 20: 0}
        for n, _, v in fields(block):
            if n == 1:
                st = [s for k, _, s in fields(v) if k == 1]
            elif n == 2:
                grp.append(v)
            elif n in meta:
                meta[n] = v if v < 1 << 63 else v - (1 << 64)
        for g in grp:
            for n, _, v in fields(g):
                if n != want:
                    break                      # a group holds one kind of element
                yield st, meta, v


def _tags(st, m) -> dict[str, str]:
    if 2 not in m:
        return {}
    return {st[k].decode(): st[v].decode() for k, v in zip(varints(m[2]), varints(m[3]))}


@dataclass
class Area:
    osm_id: str                    # 'w123' or 'r456'
    tags: dict[str, str]
    outer: list[np.ndarray]        # lines of lon/lat; closed for a way, pieces for a relation
    inner: list[np.ndarray]


def areas(path, keep) -> list[Area]:
    """Closed ways and multipolygon relations whose tags pass keep(tags)."""
    rels, member = [], set()
    for st, _, buf in groups(path, 4):
        m = {n: v for n, _, v in fields(buf)}
        t = _tags(st, m)
        if t.get("type") != "multipolygon" or not keep(t) or 9 not in m:
            continue
        mem = [(int(i), st[r] == b"inner") for i, k, r in zip(deltas(m[9]), varints(m[10]), varints(m[8])) if k == 1]
        rels.append((m[1], t, mem))
        member.update(i for i, _ in mem)
    ways, plain = {}, []
    for st, _, buf in groups(path, 3):
        m = {n: v for n, _, v in fields(buf)}
        wid = m[1]
        t = _tags(st, m)
        ok = bool(t) and keep(t)
        if not ok and wid not in member:
            continue
        refs = deltas(m.get(8, b""))
        if ok and len(refs) >= 4 and refs[0] == refs[-1]:
            plain.append((wid, t))
        elif wid not in member:
            continue
        ways[wid] = refs
    need = np.unique(np.concatenate([np.zeros(0, np.int64), *ways.values()]))
    lon, lat = np.full(len(need), np.nan), np.full(len(need), np.nan)
    for _, meta, buf in groups(path, 2):
        m = {n: v for n, _, v in fields(buf)}
        ids = deltas(m[1])
        at = np.searchsorted(need, ids)
        hit = np.flatnonzero((at < len(need)) & (need[np.minimum(at, len(need) - 1)] == ids)) if len(need) else []
        if len(hit):
            lat[at[hit]] = (deltas(m[8])[hit] * meta[17] + meta[19]) * 1e-9
            lon[at[hit]] = (deltas(m[9])[hit] * meta[17] + meta[20]) * 1e-9

    def line(wid):
        j = np.searchsorted(need, ways[wid])
        p = np.column_stack([lon[j], lat[j]])
        return None if np.isnan(p).any() else p       # a node outside the extract: the outline is not complete

    out = []
    for wid, t in plain:
        p = line(wid)
        if p is not None:
            out.append(Area(f"w{wid}", t, [p], []))
    for rid, t, mem in rels:
        parts = [(line(i), inner) if i in ways else (None, inner) for i, inner in mem]
        if parts and all(p is not None for p, _ in parts):
            out.append(Area(f"r{rid}", t, [p for p, i in parts if not i], [p for p, i in parts if i]))
    return out
