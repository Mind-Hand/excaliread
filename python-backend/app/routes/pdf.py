"""
PDF upload and management routes
"""

from fastapi import APIRouter, UploadFile, File, Depends, HTTPException
from sqlalchemy.orm import Session
from app.db.connection import get_db
from app.db.models import PDFDocument, User
from typing import Optional
import hashlib
import base64
import PyPDF2
from io import BytesIO

router = APIRouter()


# Temporary: Mock authentication (replace with real auth later)
async def get_current_user_id() -> str:
    # For MVP, return a hardcoded user ID
    # TODO: Implement real JWT authentication
    return "00000000-0000-0000-0000-000000000001"


@router.post("/upload")
async def upload_pdf(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    """
    Upload a PDF file and extract metadata
    Returns PDF document ID and metadata
    """
    # Validate file type
    if not file.content_type == "application/pdf":
        raise HTTPException(status_code=400, detail="File must be a PDF")

    # Read file content
    content = await file.read()

    # Calculate file hash for deduplication
    file_hash = hashlib.sha256(content).hexdigest()

    # Check if file already exists for this user
    existing = db.query(PDFDocument).filter_by(
        user_id=user_id,
        file_hash=file_hash
    ).first()

    if existing:
        return {
            "id": str(existing.id),
            "filename": existing.filename,
            "page_count": existing.page_count,
            "file_size": existing.file_size,
            "existed": True
        }

    # Extract text content using PyPDF2
    try:
        pdf_reader = PyPDF2.PdfReader(BytesIO(content))
        page_count = len(pdf_reader.pages)

        text_content = {}
        for i, page in enumerate(pdf_reader.pages):
            try:
                text = page.extract_text() or ""
                # Remove null bytes which PostgreSQL cannot store in text/JSON columns
                text = text.replace("\x00", "")
                text_content[i] = text
            except Exception as e:
                # If text extraction fails for a page, store empty string
                text_content[i] = ""
                print(f"Warning: Failed to extract text from page {i}: {e}")

    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to process PDF: {str(e)}")

    # Encode file content as base64 (for storage in database)
    # NOTE: In production, use object storage (S3, MinIO) instead
    file_data = base64.b64encode(content).decode('utf-8')

    # Create PDF document record
    pdf_doc = PDFDocument(
        user_id=user_id,
        filename=file.filename,
        file_size=len(content),
        page_count=page_count,
        file_hash=file_hash,
        file_data=file_data,
        text_content=text_content
    )

    db.add(pdf_doc)
    db.commit()
    db.refresh(pdf_doc)

    return {
        "id": str(pdf_doc.id),
        "filename": pdf_doc.filename,
        "page_count": pdf_doc.page_count,
        "file_size": pdf_doc.file_size,
        "existed": False
    }


@router.get("/{pdf_id}")
async def get_pdf(
    pdf_id: str,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    """
    Get PDF document metadata and content
    """
    pdf_doc = db.query(PDFDocument).filter_by(
        id=pdf_id,
        user_id=user_id
    ).first()

    if not pdf_doc:
        raise HTTPException(status_code=404, detail="PDF not found")

    return {
        "id": str(pdf_doc.id),
        "filename": pdf_doc.filename,
        "page_count": pdf_doc.page_count,
        "file_size": pdf_doc.file_size,
        "file_data": pdf_doc.file_data,  # Base64 encoded
        "text_content": pdf_doc.text_content,
        "uploaded_at": pdf_doc.uploaded_at.isoformat()
    }


@router.get("/{pdf_id}/download")
async def download_pdf(
    pdf_id: str,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    """
    Download original PDF file
    """
    from fastapi.responses import Response

    pdf_doc = db.query(PDFDocument).filter_by(
        id=pdf_id,
        user_id=user_id
    ).first()

    if not pdf_doc:
        raise HTTPException(status_code=404, detail="PDF not found")

    # Decode base64 file data
    file_content = base64.b64decode(pdf_doc.file_data)

    return Response(
        content=file_content,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{pdf_doc.filename}"'
        }
    )


@router.delete("/{pdf_id}")
async def delete_pdf(
    pdf_id: str,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    """
    Delete a PDF document
    """
    pdf_doc = db.query(PDFDocument).filter_by(
        id=pdf_id,
        user_id=user_id
    ).first()

    if not pdf_doc:
        raise HTTPException(status_code=404, detail="PDF not found")

    db.delete(pdf_doc)
    db.commit()

    return {"success": True, "message": "PDF deleted"}


@router.get("/")
async def list_pdfs(
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id),
    skip: int = 0,
    limit: int = 50
):
    """
    List all PDFs for the current user
    """
    pdfs = db.query(PDFDocument).filter_by(
        user_id=user_id
    ).order_by(
        PDFDocument.uploaded_at.desc()
    ).offset(skip).limit(limit).all()

    return {
        "pdfs": [
            {
                "id": str(pdf.id),
                "filename": pdf.filename,
                "page_count": pdf.page_count,
                "file_size": pdf.file_size,
                "uploaded_at": pdf.uploaded_at.isoformat()
            }
            for pdf in pdfs
        ],
        "total": db.query(PDFDocument).filter_by(user_id=user_id).count()
    }
