-- Excaliread Database Initialization Script
-- This script creates the necessary tables and indexes

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Users table
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    username VARCHAR(255) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- PDF Documents table
CREATE TABLE IF NOT EXISTS pdf_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    filename VARCHAR(500) NOT NULL,
    file_size BIGINT NOT NULL,
    page_count INT NOT NULL,
    file_hash VARCHAR(64) NOT NULL,
    storage_path TEXT,
    file_data TEXT,
    text_content JSONB,
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_user_docs ON pdf_documents(user_id);
CREATE INDEX IF NOT EXISTS idx_file_hash ON pdf_documents(file_hash);
CREATE INDEX IF NOT EXISTS idx_pdf_text_search ON pdf_documents USING gin (to_tsvector('english', text_content::text));

-- Excalidraw Scenes table
CREATE TABLE IF NOT EXISTS excalidraw_scenes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pdf_id UUID REFERENCES pdf_documents(id) ON DELETE CASCADE UNIQUE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    elements JSONB NOT NULL,
    files JSONB NOT NULL,
    app_state JSONB,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_scene_pdf ON excalidraw_scenes(pdf_id);

-- Annotations table
CREATE TABLE IF NOT EXISTS annotations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    scene_id UUID REFERENCES excalidraw_scenes(id) ON DELETE CASCADE,
    element_id VARCHAR(255) NOT NULL,
    annotation_type VARCHAR(50),
    pdf_page INT NOT NULL,
    selected_text TEXT,
    ai_metadata JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_scene ON annotations(scene_id);
CREATE INDEX IF NOT EXISTS idx_page ON annotations(scene_id, pdf_page);

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Trigger for users table
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Trigger for excalidraw_scenes table
CREATE TRIGGER update_scenes_updated_at BEFORE UPDATE ON excalidraw_scenes
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Insert default test user
INSERT INTO users (id, username, email, password_hash)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    'testuser',
    'test@excaliread.com',
    '$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewY5/SV3i4oHpwai'  -- password: 'test123'
)
ON CONFLICT (id) DO NOTHING;
