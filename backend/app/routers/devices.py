from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app import schemas as s
from app.deps import current_principal, get_db
from app.ratelimit import limit
from app.security import Principal
from app.services import devices as svc

router = APIRouter(prefix="/devices", tags=["notifications"])


@router.post("", response_model=s.OkOut, status_code=201, dependencies=[Depends(limit("devices", 20, 3600, per="principal"))])
def register_device(body: s.PushDeviceIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Save this browser's Web Push subscription (users and guests). Upserts by ``endpoint``:
    if another account registered the same browser, it now belongs to the caller."""
    svc.register(db, p, body.endpoint, body.keys.p256dh, body.keys.auth, body.platform)
    return {"ok": True}


@router.delete("", status_code=204)
def unregister_device(endpoint: str = Query(max_length=2000), p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """Stop push notifications to this browser. Only the caller's own subscription is deleted."""
    svc.unregister(db, p, endpoint)
    return Response(status_code=204)


@router.get("", response_model=list[s.PushDeviceOut])
def list_devices(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    """The caller's registered browsers; ``current`` marks the one this session registered."""
    return [
        s.PushDeviceOut.model_validate(d).model_copy(update={"current": d.auth_session_id == p.session_id})
        for d in svc.list_for(db, p)
    ]
