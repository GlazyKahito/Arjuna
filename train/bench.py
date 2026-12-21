import sys,time; sys.path.insert(0,'/Users/amanpandit/Desktop/Guardrails/train')
import feats, glob
m,d=feats.load_backbone()
p=glob.glob('/Users/amanpandit/Desktop/Guardrails/data/crime/raw_rwf/RWF-2000 Sliced/train/Fight/*.avi')[0]
t=time.time(); fr=feats.read_frames(p); print(len(fr),'frames decode',time.time()-t)
feats.embed(fr[:8],m,d)
t=time.time(); e=feats.embed(fr*4,m,d); print(e.shape, (time.time()-t)/len(fr*4)*1000,'ms/frame')
