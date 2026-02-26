"""
Excaliread Backend API
FastAPI application for PDF processing and AI services
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.db.connection import engine, Base
from app.routes import auth, pdf, scenes, ai, videos
import os
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Create database tables
Base.metadata.create_all(bind=engine)

# Initialize FastAPI app
app = FastAPI(
    title="Excaliread API",
    description="Backend API for AI-powered PDF reading and annotation",
    version="0.1.0",
)

# Configure CORS
origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://localhost:3001").split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(auth.router, prefix="/api/auth", tags=["Authentication"])
app.include_router(pdf.router, prefix="/api/pdf", tags=["PDF"])
app.include_router(scenes.router, prefix="/api/scenes", tags=["Scenes"])
app.include_router(ai.router, prefix="/api/ai", tags=["AI"])
app.include_router(videos.router, prefix="/api/videos", tags=["Videos"])


@app.get("/")
async def root():
    return {
        "message": "Excaliread API",
        "version": "0.1.0",
        "docs": "/docs",
    }


@app.get("/health")
async def health_check():
    return {"status": "healthy"}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=8000,
        reload=True,
    )
