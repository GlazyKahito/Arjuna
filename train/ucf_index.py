import sys, collections
sys.path.insert(0,'/Users/amanpandit/Desktop/Guardrails/train')
from remotezip import open_zip
B="https://huggingface.co/datasets/jinmang2/ucf_crime/resolve/main/"
for n in sys.argv[1:]:
    z=open_zip(B+n); il=z.infolist()
    print(n,len(il))
    c=collections.defaultdict(lambda:[0,0])
    for i in il:
        if i.is_dir(): continue
        k='/'.join(i.filename.split('/')[:-1]); c[k][0]+=1; c[k][1]+=i.file_size
    for k,v in c.items(): print(' ',k,v[0],round(v[1]/1e6),'MB')
    print(il[0].filename, il[1].filename)
