"""
SQLAlchemy database models
"""

from sqlalchemy import Column, String, Integer, BigInteger, DateTime, ForeignKey, Text, Index
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
from datetime import datetime
import uuid
from app.db.connection import Base


class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    username = Column(String(255), unique=True, nullable=False, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    pdf_documents = relationship("PDFDocument", back_populates="user", cascade="all, delete-orphan")
    scenes = relationship("ExcalidrawScene", back_populates="user", cascade="all, delete-orphan")
    video_documents = relationship("VideoDocument", back_populates="user", cascade="all, delete-orphan")


class PDFDocument(Base):
    __tablename__ = "pdf_documents"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    filename = Column(String(500), nullable=False)
    file_size = Column(BigInteger, nullable=False)
    page_count = Column(Integer, nullable=False)
    file_hash = Column(String(64), nullable=False, index=True)
    storage_path = Column(Text)  # Path to file storage (for object storage)
    file_data = Column(Text)  # Base64 encoded file data (temporary, use object storage in production)
    text_content = Column(JSONB)  # Full text by page: {0: "page 1 text...", 1: "page 2 text..."}
    uploaded_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    user = relationship("User", back_populates="pdf_documents")
    scenes = relationship("ExcalidrawScene", back_populates="pdf_document", cascade="all, delete-orphan")

    # Indexes
    __table_args__ = (
        Index("idx_user_docs", "user_id"),
        Index("idx_file_hash", "file_hash"),
    )


class ExcalidrawScene(Base):
    __tablename__ = "excalidraw_scenes"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pdf_id = Column(UUID(as_uuid=True), ForeignKey("pdf_documents.id", ondelete="CASCADE"), unique=True, nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    elements = Column(JSONB, nullable=False)  # Excalidraw elements array
    files = Column(JSONB, nullable=False)  # Binary files metadata
    app_state = Column(JSONB)  # Excalidraw AppState
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    user = relationship("User", back_populates="scenes")
    pdf_document = relationship("PDFDocument", back_populates="scenes")
    annotations = relationship("Annotation", back_populates="scene", cascade="all, delete-orphan")


class Annotation(Base):
    __tablename__ = "annotations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    scene_id = Column(UUID(as_uuid=True), ForeignKey("excalidraw_scenes.id", ondelete="CASCADE"), nullable=False)
    element_id = Column(String(255), nullable=False)  # Excalidraw element.id
    annotation_type = Column(String(50))  # 'card', 'highlight'
    pdf_page = Column(Integer, nullable=False)
    selected_text = Column(Text)
    ai_metadata = Column(JSONB)  # {operation: 'summarize', model: 'gpt-4', timestamp: ...}
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    scene = relationship("ExcalidrawScene", back_populates="annotations")

    # Indexes
    __table_args__ = (
        Index("idx_scene", "scene_id"),
        Index("idx_page", "scene_id", "pdf_page"),
    )


class VideoDocument(Base):
    __tablename__ = "video_documents"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    url = Column(Text, nullable=False)
    title = Column(String(500))  # YouTube title, null for direct video URLs
    is_youtube = Column(Integer, default=0)  # 1 = YouTube, 0 = direct URL
    youtube_video_id = Column(String(20))  # YouTube video ID (11 chars typically)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    user = relationship("User", back_populates="video_documents")

    # Indexes
    __table_args__ = (
        Index("idx_video_user", "user_id"),
        Index("idx_video_url", "url"),
    )
