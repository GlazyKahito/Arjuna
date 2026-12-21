"""Operator dashboard.  .venv/bin/python server.py demo/cameras.json  ->  http://127.0.0.1:8000

Local only by design: there is no login yet, so do not expose this port.
"""
import sys
import threading
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from guardrails.engine import Engine

engine = Engine(sys.argv[1] if len(sys.argv) > 1 else "demo/cameras.json")
app = FastAPI()
app.mount("/static", StaticFiles(directory=Path(__file__).parent / "static"))
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.middleware("http")
async def own_page_only(request, call_next):
    """Another website open in the operator's browser must not be able to press these buttons."""
    origin = request.headers.get("origin")
    if request.method == "POST" and origin not in (None, f"http://{request.headers.get('host')}"):
        return JSONResponse({"detail": "wrong origin"}, 403)
    return await call_next(request)


@app.exception_handler(KeyError)
async def gone(request, error):
    return JSONResponse({"detail": "no longer there"}, 404)


@app.get("/")
def index():
    return FileResponse(Path(__file__).parent / "static" / "index.html")


@app.get("/state")
def state():
    return engine.state()


@app.get("/view/{cam}")
def view(cam: str):
    if cam not in engine.cameras or not engine.cameras[cam].jpeg:
        raise HTTPException(404)
    return Response(engine.cameras[cam].jpeg, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@app.get("/crop/{cam}/{track}")
def crop(cam: str, track: int):
    if (cam, track) not in engine.crops:
        raise HTTPException(404)
    return Response(engine.crops[cam, track], media_type="image/jpeg")


@app.post("/mark/{cam}")
def mark(cam: str, x: float, y: float):
    if cam not in engine.cameras:
        raise HTTPException(404)
    case = engine.mark(cam, x, y)
    return {"case": case.id if case else None}


@app.post("/alerts/{alert_id}")
def alert(alert_id: int, confirm: bool):
    engine.resolve_alert(alert_id, confirm)
    return {}


@app.post("/cases/{case_id}/judge")
def judge(case_id: int, cam: str, track: int, same: bool):
    try:
        engine.judge(case_id, cam, track, same)
    except KeyError:
        raise HTTPException(409, "that sighting is no longer a candidate")
    return {}


@app.post("/cases/{case_id}/close")
def close(case_id: int):
    engine.close(case_id)
    return {}


threading.Thread(target=engine.run, daemon=True).start()
uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")
