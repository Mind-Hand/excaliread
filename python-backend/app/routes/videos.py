"""
Video document storage routes
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from app.db.connection import get_db
from app.db.models import VideoDocument
from typing import Optional
from datetime import datetime

router = APIRouter()


# Temporary: Mock authentication (same as pdf.py / scenes.py)
async def get_current_user_id() -> str:
    return "00000000-0000-0000-0000-000000000001"


class CreateVideoRequest(BaseModel):
    url: str
    title: Optional[str] = None
    is_youtube: bool = False
    youtube_video_id: Optional[str] = None


class UpdateVideoRequest(BaseModel):
    title: Optional[str] = None


@router.post("/")
async def create_video(
    request: CreateVideoRequest,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    """
    Save a video URL to the database.
    Deduplicates by URL + user_id.
    """
    # Check if same URL already saved for this user
    existing = db.query(VideoDocument).filter_by(
        user_id=user_id,
        url=request.url
    ).first()

    if existing:
        # Update existing record
        if request.title:
            existing.title = request.title
        existing.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(existing)
        return {
            "id": str(existing.id),
            "url": existing.url,
            "title": existing.title,
            "is_youtube": bool(existing.is_youtube),
            "youtube_video_id": existing.youtube_video_id,
            "created": False
        }

    # Create new record
    video = VideoDocument(
        user_id=user_id,
        url=request.url,
        title=request.title,
        is_youtube=1 if request.is_youtube else 0,
        youtube_video_id=request.youtube_video_id,
    )
    db.add(video)
    db.commit()
    db.refresh(video)

    return {
        "id": str(video.id),
        "url": video.url,
        "title": video.title,
        "is_youtube": bool(video.is_youtube),
        "youtube_video_id": video.youtube_video_id,
        "created": True
    }


@router.get("/")
async def list_videos(
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
    skip: int = 0,
    limit: int = 50
):
    """
    List all saved videos for the current user
    """
    videos = db.query(VideoDocument).filter_by(
        user_id=user_id
    ).order_by(
        VideoDocument.updated_at.desc()
    ).offset(skip).limit(limit).all()

    return {
        "videos": [
            {
                "id": str(video.id),
                "url": video.url,
                "title": video.title,
                "is_youtube": bool(video.is_youtube),
                "youtube_video_id": video.youtube_video_id,
                "created_at": video.created_at.isoformat(),
                "updated_at": video.updated_at.isoformat(),
            }
            for video in videos
        ],
        "total": db.query(VideoDocument).filter_by(user_id=user_id).count()
    }


@router.get("/{video_id}")
async def get_video(
    video_id: str,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    """
    Get a specific video by ID
    """
    video = db.query(VideoDocument).filter_by(
        id=video_id,
        user_id=user_id
    ).first()

    if not video:
        raise HTTPException(status_code=404, detail="Video not found")

    return {
        "id": str(video.id),
        "url": video.url,
        "title": video.title,
        "is_youtube": bool(video.is_youtube),
        "youtube_video_id": video.youtube_video_id,
        "created_at": video.created_at.isoformat(),
        "updated_at": video.updated_at.isoformat(),
    }


@router.put("/{video_id}")
async def update_video(
    video_id: str,
    request: UpdateVideoRequest,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    """
    Update a video record (e.g., title)
    """
    video = db.query(VideoDocument).filter_by(
        id=video_id,
        user_id=user_id
    ).first()

    if not video:
        raise HTTPException(status_code=404, detail="Video not found")

    if request.title is not None:
        video.title = request.title
    video.updated_at = datetime.utcnow()

    db.commit()
    db.refresh(video)

    return {
        "id": str(video.id),
        "url": video.url,
        "title": video.title,
        "updated_at": video.updated_at.isoformat(),
    }


@router.delete("/{video_id}")
async def delete_video(
    video_id: str,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    """
    Delete a video record
    """
    video = db.query(VideoDocument).filter_by(
        id=video_id,
        user_id=user_id
    ).first()

    if not video:
        raise HTTPException(status_code=404, detail="Video not found")

    db.delete(video)
    db.commit()

    return {"success": True, "message": "Video deleted"}
