"""Range-fetch selected UCF-Crime videos (raw deflate member via curl), extract features, delete video."""
import sys, os, json, random, struct, zlib, subprocess, queue, threading, numpy as np
sys.path.insert(0,'/Users/amanpandit/Desktop/Guardrails/train')
from remotezip import open_zip
import feats, cv2
R="/Users/amanpandit/Desktop/Guardrails/data/crime"
B="https://huggingface.co/datasets/jinmang2/ucf_crime/resolve/main/"
SCR=R+"/raw_ucf_tmp"; os.makedirs(SCR,exist_ok=True)
ix=json.load(open(R+"/ucf_index.json"))
test=set(l.strip().split('/')[-1] for l in open(R+'/ucf_meta/Anomaly_Test.txt'))
ann={}
for l in open(R+'/ucf_meta/Temporal_Anomaly_Annotation_for_Testing_Videos.txt'):
    p=l.split()
    if len(p)>=6: ann[p[0]]=[(int(p[2]),int(p[3])),(int(p[4]),int(p[5]))]
CAP=30e6
# zip, class-dir, n_test, n_train, label
PLAN=[("Anomaly-Videos-Part-2.zip","Fighting",5,15,"fight"),
      ("Anomaly-Videos-Part-3.zip","RoadAccidents",12,20,"accident"),
      ("Anomaly-Videos-Part-3.zip","Robbery",5,15,"robbery_theft"),
      ("Anomaly-Videos-Part-4.zip","Stealing",5,10,"robbery_theft"),
      ("Normal_Videos_for_Event_Recognition.zip","Normal_Videos_for_Event_Recognition",0,20,"normal"),
      ("Testing_Normal_Videos.zip","Testing_Normal_Videos_Anomaly",25,0,"normal"),
      ("Training-Normal-Videos-Part-1.zip","Training-Normal-Videos-Part-1",0,25,"normal")]
rng=random.Random(0)
todo=[]
zips={}
for zn,cd,nt,ntr,lab in PLAN:
    cand=[(f,s) for f,s,t in ix[zn] if f.split('/')[-2]==cd and s<=CAP]
    istest=lambda f: f.split('/')[-1] in test or zn.startswith("Testing_Normal")
    te=[c for c in cand if istest(c[0])]; tr=[c for c in cand if not istest(c[0])]
    rng.shuffle(te); rng.shuffle(tr)
    for f,s in te[:nt]: todo.append((zn,f,s,lab,cd,"test"))
    for f,s in tr[:ntr]: todo.append((zn,f,s,lab,cd,"train"))
print(len(todo),"videos",sum(t[2] for t in todo)//10**6,"MB",flush=True)
# header offsets
need=sorted(set(t[0] for t in todo)); info={}
for zn in need:
    z=open_zip(B+zn)
    for i in z.infolist(): info[(zn,i.filename)]=(i.header_offset,i.compress_size,i.file_size,zn)
    print("indexed",zn,flush=True)
def fetch(t):
    zn,f,s,lab,cd,sp=t
    off,cs,fs,_=info[(zn,f)]; vid="ucf_"+f.split('/')[-1][:-4]; out=f"{SCR}/{vid}.mp4"
    n=30+len(f.encode())+1024+cs
    blob=subprocess.run(["curl","-sL","--fail","--retry","3","--max-time","900","-r",f"{off}-{off+n-1}",B+zn],capture_output=True,check=True).stdout
    nl,el=struct.unpack("<HH",blob[26:30]); data=blob[30+nl+el:30+nl+el+cs]
    raw=zlib.decompressobj(-15).decompress(data)
    assert len(raw)==fs
    open(out,"wb").write(raw); return t,vid,out
q=queue.Queue(maxsize=6)
def worker(items):
    for t in items:
        vid="ucf_"+t[1].split('/')[-1][:-4]
        if os.path.exists(f"{R}/feats/{vid}.npy"): continue
        try: q.put(fetch(t))
        except Exception as e: print("fetch fail",t[1],repr(e)[:100],flush=True)
    q.put(None)
NW=4
th=[threading.Thread(target=worker,args=(todo[i::NW],),daemon=True) for i in range(NW)]
[x.start() for x in th]
m,d=feats.load_backbone(); done=0; fin=0
meta=[]
if os.path.exists(R+"/meta_ucf.json"): meta=json.load(open(R+"/meta_ucf.json"))
have={x["id"] for x in meta}
while fin<NW:
    it=q.get()
    if it is None: fin+=1; continue
    t,vid,path=it; zn,f,s,lab,cd,sp=t
    cap=cv2.VideoCapture(path); fps=cap.get(cv2.CAP_PROP_FPS) or 30; cap.release()
    fr=feats.read_frames(path)
    os.remove(path)
    if len(fr)>=4:
        np.save(f"{R}/feats/{vid}.npy",feats.embed(fr,m,d))
        nm=f.split('/')[-1]
        ev=[[a/fps,b/fps] for a,b in ann.get(nm,[]) if a>=0]
        if vid not in have:
            meta.append(dict(id=vid,source="ucf",split=sp,label=lab,group=vid,orig=cd,events=ev,has_ann=nm in ann,fps=fps)); have.add(vid)
        done+=1
        json.dump(meta,open(R+"/meta_ucf.json","w"))
        if done%10==0: print("done",done,flush=True)
print("finished",done,flush=True)
