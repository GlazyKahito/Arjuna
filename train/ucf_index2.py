import sys, json
sys.path.insert(0,'/Users/amanpandit/Desktop/Guardrails/train')
from remotezip import open_zip
B="https://huggingface.co/datasets/jinmang2/ucf_crime/resolve/main/"
out={}
for n in ["Anomaly-Videos-Part-2.zip","Anomaly-Videos-Part-3.zip","Anomaly-Videos-Part-4.zip","Normal_Videos_for_Event_Recognition.zip","Testing_Normal_Videos.zip","Training-Normal-Videos-Part-1.zip"]:
    z=open_zip(B+n)
    out[n]=[[i.filename,i.file_size,i.compress_type] for i in z.infolist() if not i.is_dir() and i.filename.endswith('.mp4') and '__MACOSX' not in i.filename and '..' not in i.filename]
    print(n,len(out[n]),flush=True)
json.dump(out,open('/Users/amanpandit/Desktop/Guardrails/data/crime/ucf_index.json','w'))
