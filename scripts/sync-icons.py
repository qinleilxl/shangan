"""Export the shared web artwork to the hosted site and native asset catalog."""
from pathlib import Path
from xml.etree import ElementTree as ET
import base64
import json
import re
import shutil

project = Path(__file__).resolve().parents[1]
public = project / "web/public"
icons = public / "icons"
ipad = project / "iPad/Shangan"
catalog = ipad / "Assets.xcassets"
hosted = project / "sites/shangan/web/public"
namespace = "http://www.w3.org/2000/svg"
ET.register_namespace("", namespace)
glyphs = {s.attrib["id"]: s for s in ET.parse(icons / "controls.svg").getroot()}
native = "\n".join(p.read_text() for p in ipad.glob("*.swift"))
for name in sorted(set(re.findall(r'"((?:ink|sticker)-[A-Za-z]+)"', native))):
    style, key = name.split("-", 1)
    folder = catalog / (name + ".imageset")
    folder.mkdir(exist_ok=True)
    metadata = {"info": {"author": "xcode", "version": 1}}
    if style == "sticker":
        filename = key + ".png"
        shutil.copyfile(icons / filename, folder / filename)
    else:
        # Filled variants remain distinguishable when the button is selected.
        solid = key.endswith("Filled")
        symbol = glyphs[key.removesuffix("Filled")]
        filename = key + ".svg"
        svg = ET.Element(f"{{{namespace}}}svg", {
            "width": "24", "height": "24", "viewBox": symbol.attrib["viewBox"],
            "fill": "black" if solid else "none", "stroke": "black",
            "stroke-width": "2.1", "stroke-linecap": "round", "stroke-linejoin": "round",
        })
        svg.extend(symbol)
        (folder / filename).write_bytes(ET.tostring(svg) + b"\n")
        metadata["properties"] = {"preserves-vector-representation": True, "template-rendering-intent": "template"}
    metadata["images"] = [{"filename": filename, "idiom": "universal"}]
    if name == "sticker-loading":
        metadata["images"][0]["scale"] = "3x"  # Keep launch artwork at the same size as the in-app state.
    (folder / "Contents.json").write_text(json.dumps(metadata, indent=2) + "\n")

# Keep bookmarked image URLs and the standalone sign-in shell on the same artwork.
for legacy, key in [("logo", "brand"), ("avatar", "avatar")]:
    encoded = base64.b64encode((icons / (key + ".png")).read_bytes()).decode("ascii")
    (public / (legacy + ".svg")).write_text(
        f'<svg xmlns="{namespace}" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 180 180">'
        f'<image width="180" height="180" xlink:href="data:image/png;base64,{encoded}"/></svg>\n'
    )
    shutil.copyfile(public / (legacy + ".svg"), hosted / (legacy + ".svg"))
shutil.copytree(icons, hosted / "icons", dirs_exist_ok=True)
