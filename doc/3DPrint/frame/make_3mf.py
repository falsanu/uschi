#!/usr/bin/env python3
"""Pack a corner and its accent stripe into one two-colour 3MF (Issue #72).

Each 3MF holds one object with two parts (frame + accent), coloured black and lime,
so a multi-material slicer loads it as one object and each part gets its own filament.

Usage: python3 make_3mf.py            # all four corners, from stl/ into 3mf/
"""
import os
import re
import struct
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
COLORS = [("Rahmen", "#141414FF"), ("Akzent", "#D3FC03FF")]


def read_stl(path):
    data = open(path, "rb").read()
    tris = []
    if data[:5] == b"solid" and b"facet" in data[:400]:
        v = [tuple(map(float, m)) for m in re.findall(rb"vertex\s+(\S+)\s+(\S+)\s+(\S+)", data)]
        tris = [v[i:i + 3] for i in range(0, len(v), 3)]
    else:
        n = struct.unpack("<I", data[80:84])[0]
        for i in range(n):
            f = struct.unpack("<12f", data[84 + i * 50:84 + i * 50 + 48])
            tris.append([f[3:6], f[6:9], f[9:12]])
    verts, index, faces = [], {}, []
    for t in tris:
        ids = []
        for p in t:
            key = tuple(round(c, 5) for c in p)
            if key not in index:
                index[key] = len(verts)
                verts.append(key)
            ids.append(index[key])
        if len(set(ids)) == 3:
            faces.append(ids)
    return verts, faces


def mesh_xml(oid, name, pindex, verts, faces):
    vs = "".join(f'<vertex x="{x:.5f}" y="{y:.5f}" z="{z:.5f}"/>' for x, y, z in verts)
    ts = "".join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in faces)
    return (f'<object id="{oid}" name="{name}" type="model" pid="1" pindex="{pindex}">'
            f"<mesh><vertices>{vs}</vertices><triangles>{ts}</triangles></mesh></object>")


def make(corner, out):
    parts = [read_stl(os.path.join(HERE, "stl", f"corner_{corner}.stl")),
             read_stl(os.path.join(HERE, "stl", f"accent_{corner}.stl"))]
    mats = "".join(f'<base name="{n}" displaycolor="{c}"/>' for n, c in COLORS)
    objs = "".join(mesh_xml(i + 2, COLORS[i][0], i, *parts[i]) for i in range(2))
    model = ('<?xml version="1.0" encoding="UTF-8"?>'
             '<model unit="millimeter" xml:lang="en-US" '
             'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">'
             f'<resources><basematerials id="1">{mats}</basematerials>{objs}'
             f'<object id="4" name="Ecke {corner}" type="model"><components>'
             '<component objectid="2"/><component objectid="3"/></components></object>'
             '</resources><build><item objectid="4"/></build></model>')
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml",
                   '<?xml version="1.0" encoding="UTF-8"?>'
                   '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
                   "</Types>")
        z.writestr("_rels/.rels",
                   '<?xml version="1.0" encoding="UTF-8"?>'
                   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Target="/3D/3dmodel.model" Id="rel0" '
                   'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')
        z.writestr("3D/3dmodel.model", model)


if __name__ == "__main__":
    os.makedirs(os.path.join(HERE, "3mf"), exist_ok=True)
    for c in ["bl", "br", "tl", "tr"]:
        out = os.path.join(HERE, "3mf", f"corner_{c}.3mf")
        make(c, out)
        print(out, os.path.getsize(out) // 1024, "KiB")
