"""Browser Web Push subscriptions ("devices") for users and guests.

The notification service needs each recipient's subscriptions to push to them; the backend
stores them here and sends them along with every notification (see ``notifications``).
"""
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.db import utcnow
from app.errors import Conflict
from app.models import PushDevice
from app.security import Principal

MAX_DEVICES_PER_PERSON = 10


def register(db: Session, principal: Principal, endpoint: str, p256dh: str, auth: str, platform: str = "web") -> PushDevice:
    """Save a subscription, or re-point an existing one (same browser, new account) to the caller."""
    now = utcnow()
    device = db.scalar(select(PushDevice).where(PushDevice.endpoint == endpoint))
    if device is None or not principal.is_actor_of(device):
        count = db.scalar(select(func.count()).select_from(PushDevice).where(principal.owns(PushDevice)))
        if count >= MAX_DEVICES_PER_PERSON:
            raise Conflict(
                f"Notifications are already on for {MAX_DEVICES_PER_PERSON} browsers; turn them off on one first",
                code="too_many_devices",
            )
    if device is None:
        device = PushDevice(endpoint=endpoint, created_at=now)
        db.add(device)
    device.user_id = principal.user_id
    device.guest_id = principal.guest_id
    device.p256dh = p256dh
    device.auth = auth
    device.platform = platform
    device.auth_session_id = principal.session_id
    device.last_used_at = now
    db.commit()
    return device


def unregister(db: Session, principal: Principal, endpoint: str) -> None:
    """Delete the caller's subscription for ``endpoint`` (someone else's is left alone)."""
    db.execute(delete(PushDevice).where(PushDevice.endpoint == endpoint, principal.owns(PushDevice)))
    db.commit()


def list_for(db: Session, principal: Principal) -> list[PushDevice]:
    return list(db.scalars(select(PushDevice).where(principal.owns(PushDevice)).order_by(PushDevice.created_at)))


def for_recipient(db: Session, user_id: str | None, guest_id: str | None) -> list[PushDevice]:
    q = select(PushDevice)
    q = q.where(PushDevice.user_id == user_id) if user_id else q.where(PushDevice.guest_id == guest_id)
    return list(db.scalars(q.order_by(PushDevice.created_at)))


def delete_endpoints(db: Session, endpoints: list[str]) -> None:
    """Remove subscriptions the push service reported as gone. The caller commits."""
    if endpoints:
        db.execute(delete(PushDevice).where(PushDevice.endpoint.in_(endpoints)))


def delete_for_session(db: Session, session_id: str) -> None:
    """Stop pushes to the browser that registered with this session (on logout). The caller commits."""
    db.execute(delete(PushDevice).where(PushDevice.auth_session_id == session_id))
