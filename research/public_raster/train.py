"""Train and evaluate a small whole-sheet centre detector on label-free rendered CAD."""
import argparse
import hashlib
import io
import json
import math
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import numpy as np
from PIL import Image
import resvg_py
import torch
from torch import nn
from torch.nn import functional as F

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from public_geometry.cad import ARCHIVES, filehash, prefix
from public_geometry.vector import NAMES, iou, parse

SEED=2501
IMAGE=144
GRID=36
EPOCHS=10
CUTOFFS=(0.12,0.20,0.28,0.36,0.44,0.52,0.60)
ATTRS={"path":("d","transform"),"circle":("cx","cy","r","transform"),"ellipse":("cx","cy","rx","ry","transform")}


def render(blob):
    root=ET.fromstring(blob)
    _,_,w,h=map(float,root.attrib["viewBox"].split())
    edge=max(w,h)
    svg=ET.Element("svg",dict(xmlns="http://www.w3.org/2000/svg",viewBox=f"0 0 {edge} {edge}",
                              width=str(IMAGE),height=str(IMAGE),fill="none",stroke="black"))
    svg.set("stroke-width", str(edge/IMAGE*0.85))
    for element in root.iter():
        tag=element.tag.rsplit("}",1)[-1]
        if tag in ATTRS:
            ET.SubElement(svg,tag,{k:element.get(k) for k in ATTRS[tag] if k in element.attrib})
    result=resvg_py.svg_to_bytes(svg_string=ET.tostring(svg,encoding="unicode"),background="white",skip_system_fonts=True)
    return 255-np.asarray(Image.open(io.BytesIO(result)).convert("L"))


def load(archive,names):
    pixels=[];truth=[]
    with ZipFile(archive) as z:
        for name in names:
            source=z.read(name)
            pixels.append(render(source))
            # Targets remain a separate branch. No XML attributes, mark names or labels enter the network.
            _,targets,_=parse(source)
            truth.append([(t.kind,t.bounds) for t in targets])
    return torch.from_numpy(np.stack(pixels)[:,None].copy()),truth


def block(cin,cout,stride=1):
    return nn.Sequential(nn.Conv2d(cin,cout,3,stride,1,bias=False),nn.BatchNorm2d(cout),nn.ReLU())


class Detector(nn.Module):
    def __init__(self):
        super().__init__()
        self.backbone=nn.Sequential(block(1,12,2),block(12,20,2),block(20,32),block(32,32),block(32,32))
        self.heat=nn.Conv2d(32,6,1)
        self.box=nn.Conv2d(32,4,1)
        nn.init.constant_(self.heat.bias,-2.5)

    def forward(self,x):
        features=self.backbone(x.float()/255)
        return self.heat(features),self.box(features)


def targets(truth):
    heat=np.zeros((len(truth),6,GRID,GRID),dtype=np.float32)
    box=np.zeros((len(truth),4,GRID,GRID),dtype=np.float32)
    visible=np.zeros((len(truth),GRID,GRID),dtype=bool)
    for i,items in enumerate(truth):
        for kind,(x0,y0,x1,y1) in items:
            cx=(x0+x1)/2*GRID/140;cy=(y0+y1)/2*GRID/140
            x,y=int(cx),int(cy)
            if not (0<=x<GRID and 0<=y<GRID) or x1<=x0 or y1<=y0:continue
            heat[i,kind,y,x]=1
            if not visible[i,y,x]:
                box[i,:,y,x]=[cx-x,cy-y,math.log((x1-x0)*GRID/140),math.log((y1-y0)*GRID/140)]
                visible[i,y,x]=True
    return tuple(torch.from_numpy(a) for a in [heat,box,visible])


def train(images,truth):
    net=Detector()
    optimiser=torch.optim.AdamW(net.parameters(),lr=.002)
    heat,boxes,visible=targets(truth);losses=[]
    for epoch in range(EPOCHS):
        batches=[]
        for ids in torch.randperm(len(images)).split(24):
            logits,pred=net(images[ids]);p=logits.sigmoid();g=heat[ids];mask=visible[ids]
            pos=-g*(1-p).square()*F.logsigmoid(logits)
            neg=-(1-g)*p.square()*F.logsigmoid(-logits)
            loss=(pos+neg).sum()/g.sum().clamp_min(1)
            if mask.any():
                loss+=F.smooth_l1_loss(pred.permute(0,2,3,1)[mask],boxes[ids].permute(0,2,3,1)[mask])
            optimiser.zero_grad();loss.backward();optimiser.step();batches.append(loss.item())
        losses.append(round(float(np.mean(batches)),5))
        print("Epoch",epoch+1,"mean loss",losses[-1],flush=True)
    return net.eval(),losses


@torch.no_grad()
def proposals(net,images):
    out=[]
    for batch in images.split(24):
        scores,boxes=net(batch);scores=scores.sigmoid()
        scores=scores*(scores==F.max_pool2d(scores,3,1,1))
        peaks,indices=scores.flatten(1).topk(96,dim=1)
        for vals,idx,reg in zip(peaks,indices,boxes):
            kept=[]
            for score,index in zip(vals.tolist(),idx.tolist()):
                if score<min(CUTOFFS):break
                kind,cell=divmod(index,GRID*GRID);y,x=divmod(cell,GRID)
                dx,dy,lw,lh=reg[:,y,x].tolist()
                cx=(x+dx)*140/GRID;cy=(y+dy)*140/GRID
                w=math.exp(min(5,lw))*140/GRID;h=math.exp(min(5,lh))*140/GRID
                b=(cx-w/2,cy-h/2,cx+w/2,cy+h/2)
                if not any(iou(b,prev[2])>.55 for prev in kept):
                    kept.append((score,kind,b))
            out.append(kept)
    return out


def measure(predictions,truth,threshold):
    counts=np.zeros((6,3),dtype=int);negative=0;negative_fp=0
    for proposals_,ref in zip(predictions,truth):
        matched=set();eligible=[p for p in proposals_ if p[0]>=threshold]
        if not ref:negative+=1;negative_fp+=bool(eligible)
        for _,kind,b in eligible:
            overlap,index=max(((iou(b,t),i) for i,(k,t) in enumerate(ref) if k==kind and i not in matched),default=(0,-1))
            if overlap>=.5:matched.add(index);counts[kind,0]+=1
            else:counts[kind,1]+=1
        for i,(kind,_) in enumerate(ref):
            if i not in matched:counts[kind,2]+=1
    def metrics(items):
        tp,fp,fn=map(int,items)
        return dict(tp=tp,fp=fp,fn=fn,precision=round(tp/(tp+fp),5) if tp+fp else 0,
                    recall=round(tp/(tp+fn),5) if tp+fn else None,f1=round(2*tp/(2*tp+fp+fn),5) if 2*tp+fp+fn else None)
    return dict(micro=metrics(counts.sum(axis=0)),perClass={name:metrics(c) for name,c in zip(NAMES,counts)},negativeCrops=negative,negativeCropsWithProposal=negative_fp)


def run(args):
    torch.manual_seed(SEED);torch.set_num_threads(3);torch.use_deterministic_algorithms(True)
    for name,path in (("train",args.train),("test",args.test)):
        if filehash(path)!=ARCHIVES[name]:raise ValueError("Unexpected original "+name+" archive")
    split=json.loads(args.index.read_text())
    for name in split:split[name]=sorted(split[name])
    splits=[set(map(prefix,split[k])) for k in ("fit","calibration","test")]
    if any(a & b for i,a in enumerate(splits) for b in splits[i+1:]):raise ValueError("Overlapping groups")
    if [len(split[k]) for k in ("fit","calibration","test")]!=[784,134,3283]:raise ValueError("Unexpected split sizes")
    x,y=load(args.train,split["fit"]);net,losses=train(x,y)
    xc,yc=load(args.train,split["calibration"]);pc=proposals(net,xc)
    calibration=[{"cutoff":t,"f1":measure(pc,yc,t)["micro"]["f1"]} for t in CUTOFFS]
    threshold=max(calibration,key=lambda row:(row["f1"],row["cutoff"]))["cutoff"]
    if args.weights:
        torch.save({"state":net.state_dict(),"cutoff":threshold,"imageSize":IMAGE,"classes":list(NAMES)},args.weights)
    del x,xc,pc
    print("Frozen calibration cutoff",threshold,flush=True)
    xt,yt=load(args.test,split["test"]);report=measure(proposals(net,xt),yt,threshold)
    report.update(seed=SEED,epochs=EPOCHS,imageSize=IMAGE,parameters=sum(p.numel() for p in net.parameters()),
                  protocol="Whole-crop grayscale pixels, six class heatmaps, one regressed box per cell, IoU 0.50 with exact class",
                  split={k:len(split[k]) for k in split},calibration=calibration,selectedCutoff=threshold,lossByEpoch=losses,
                  splitDigest=hashlib.sha256(json.dumps(split,sort_keys=True).encode()).hexdigest(),sourceSHA256=ARCHIVES)
    args.output.write_text(json.dumps(report,indent=2)+"\n");print(report["micro"],flush=True)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    for key in ["train","test","index","output"]:p.add_argument(key,type=Path)
    p.add_argument("--weights",type=Path,help="Optional local checkpoint, generated from your licensed archives")
    run(p.parse_args())
