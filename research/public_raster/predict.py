"""Apply the locally trained detector to a drawing raster and write source-pixel boxes."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
import torch

from train import Detector, IMAGE, NAMES, proposals


def detect(weights, path):
    weights = torch.load(weights, map_location="cpu", weights_only=True)
    if weights["imageSize"] != IMAGE or weights["classes"] != list(NAMES):
        raise ValueError("Unexpected detector geometry or class order")
    model = Detector()
    model.load_state_dict(weights["state"])
    model.eval()
    with Image.open(path) as image:
        grey = ImageOps.exif_transpose(image).convert("L")
        w,h = grey.size
        edge = max(w,h)
        small = grey.resize((max(1,round(w*IMAGE/edge)), max(1,round(h*IMAGE/edge))), Image.Resampling.BILINEAR)
        frame = Image.new("L",(IMAGE,IMAGE),255)
        frame.paste(small,(0,0))
    tensor=torch.from_numpy((255-np.asarray(frame)).copy())[None,None]
    boxes=[]
    for score, kind, (x0,y0,x1,y1) in proposals(model,tensor)[0]:
        if score < weights["cutoff"]:
            continue
        coords=[max(0.,min(limit,value*edge/140)) for limit,value in zip([w,h,w,h],[x0,y0,x1,y1])]
        if coords[0] < coords[2] and coords[1] < coords[3]:
            boxes.append({"type":NAMES[kind],"score":round(score,5),"xyxy":[round(v,2) for v in coords]})
    return {"inputPixels":[w,h],"coordinateOrigin":"top left, original image after EXIF orientation",
            "cutoff":weights["cutoff"],"unreviewedProposals":boxes,"productionReleased":False}


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("weights",type=Path);parser.add_argument("image",type=Path)
    args=parser.parse_args()
    print(json.dumps(detect(args.weights,args.image),indent=2))
