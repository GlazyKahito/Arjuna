import io, subprocess, zipfile
class RangeFile(io.RawIOBase):
    def __init__(self, url):
        self.url=url; self.pos=0
        h=subprocess.run(["curl","-sIL","-r","0-0",url],capture_output=True,text=True).stdout
        self.size=int([l for l in h.splitlines() if l.lower().startswith("content-range")][-1].split("/")[1]); self.final=url
    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos
    def seek(self, o, w=0):
        self.pos = o if w==0 else self.pos+o if w==1 else self.size+o
        return self.pos
    def read(self, n=-1):
        if n<0 or self.pos+n>self.size: n=self.size-self.pos
        if n<=0: return b""
        d=subprocess.run(["curl","-sL","--fail","--retry","3","--max-time","300","-r",f"{self.pos}-{self.pos+n-1}",self.final],capture_output=True,check=True).stdout; self.pos+=len(d); return d
    def readinto(self,b):
        d=self.read(len(b)); b[:len(d)]=d; return len(d)
def open_zip(url): return zipfile.ZipFile(RangeFile(url))
