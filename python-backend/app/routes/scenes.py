"""
Excalidraw scene storage routes
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from app.db.connection import get_db
from app.db.models import ExcalidrawScene, PDFDocument
from typing import Any, Dict, List
from datetime import datetime

router = APIRouter()


def _strip_null_chars(obj: Any) -> Any:
    """
    Recursively strip \\u0000 (null) characters from strings in data structures.
    PostgreSQL cannot store null characters in text/JSONB columns.
    """
    if isinstance(obj, str):
        return obj.replace("\x00", "")
    elif isinstance(obj, dict):
        return {k: _strip_null_chars(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [_strip_null_chars(item) for item in obj]
    return obj


# Temporary: Mock authentication (same as pdf.py)
async def get_current_user_id() -> str:
    return "00000000-0000-0000-0000-000000000001"


class SaveSceneRequest(BaseModel):
    pdf_id: str
    elements: List[Dict[str, Any]]
    files: Dict[str, Any]
    app_state: Dict[str, Any] = {}


@router.post("/")
async def save_scene(
    request: SaveSceneRequest,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    """
    Save or update an Excalidraw scene for a PDF document
    """
    # Verify PDF exists and belongs to user
    pdf_doc = db.query(PDFDocument).filter_by(
        id=request.pdf_id,
        user_id=user_id
    ).first()

    if not pdf_doc:
        raise HTTPException(status_code=404, detail="PDF not found")

    # Sanitize data: strip null characters that PostgreSQL cannot store
    sanitized_elements = _strip_null_chars(request.elements)
    sanitized_files = _strip_null_chars(request.files)
    sanitized_app_state = _strip_null_chars(request.app_state)

    # Check if scene already exists
    scene = db.query(ExcalidrawScene).filter_by(
        pdf_id=request.pdf_id
    ).first()

    if scene:
        # Update existing scene
        scene.elements = sanitized_elements
        scene.files = sanitized_files
        scene.app_state = sanitized_app_state
        scene.updated_at = datetime.utcnow()
    else:
        # Create new scene
        scene = ExcalidrawScene(
            pdf_id=request.pdf_id,
            user_id=user_id,
            elements=sanitized_elements,
            files=sanitized_files,
            app_state=sanitized_app_state
        )
        db.add(scene)

    db.commit()
    db.refresh(scene)

    return {
        "success": True,
        "scene_id": str(scene.id),
        "updated_at": scene.updated_at.isoformat()
    }


@router.get("/{pdf_id}")
async def load_scene(
    pdf_id: str,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    """
    Load an Excalidraw scene for a PDF document
    """
    # Verify PDF belongs to user
    pdf_doc = db.query(PDFDocument).filter_by(
        id=pdf_id,
        user_id=user_id
    ).first()

    if not pdf_doc:
        raise HTTPException(status_code=404, detail="PDF not found")

    # Load scene
    scene = db.query(ExcalidrawScene).filter_by(
        pdf_id=pdf_id
    ).first()

    if not scene:
        raise HTTPException(status_code=404, detail="Scene not found")

    return {
        "scene_id": str(scene.id),
        "pdf_id": str(scene.pdf_id),
        "elements": scene.elements,
        "files": scene.files,
        "app_state": scene.app_state,
        "updated_at": scene.updated_at.isoformat()
    }


@router.delete("/{pdf_id}")
async def delete_scene(
    pdf_id: str,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    """
    Delete a scene (when PDF is deleted)
    """
    # Verify PDF belongs to user
    pdf_doc = db.query(PDFDocument).filter_by(
        id=pdf_id,
        user_id=user_id
    ).first()

    if not pdf_doc:
        raise HTTPException(status_code=404, detail="PDF not found")

    # Delete scene
    scene = db.query(ExcalidrawScene).filter_by(
        pdf_id=pdf_id
    ).first()

    if scene:
        db.delete(scene)
        db.commit()

    return {"success": True, "message": "Scene deleted"}


@router.get("/")
async def list_scenes(
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
    skip: int = 0,
    limit: int = 50
):
    """
    List all scenes for the current user
    """
    scenes = db.query(ExcalidrawScene).filter_by(
        user_id=user_id
    ).order_by(
        ExcalidrawScene.updated_at.desc()
    ).offset(skip).limit(limit).all()

    return {
        "scenes": [
            {
                "scene_id": str(scene.id),
                "pdf_id": str(scene.pdf_id),
                "element_count": len(scene.elements) if scene.elements else 0,
                "updated_at": scene.updated_at.isoformat()
            }
            for scene in scenes
        ],
        "total": db.query(ExcalidrawScene).filter_by(user_id=user_id).count()
    }
