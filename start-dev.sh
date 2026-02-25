#!/bin/bash

# Excaliread Quick Start Script
# 快速启动开发环境

set -e

echo "🚀 Excaliread 开发环境启动中..."
echo ""

# Check if Docker is running
if ! docker info > /dev/null 2>&1; then
    echo "❌ Docker 未运行,请先启动 Docker Desktop"
    exit 1
fi

# Start PostgreSQL
echo "📦 启动 PostgreSQL..."
docker-compose up -d postgres

# Wait for PostgreSQL to be ready
echo "⏳ 等待数据库就绪..."
sleep 5

# Check if database is ready
until docker exec excaliread-postgres pg_isready -U liliangcai -d excaliread > /dev/null 2>&1; do
    echo "   等待 PostgreSQL..."
    sleep 2
done

echo "✅ PostgreSQL 已就绪"
echo ""

# Check if .env exists
if [ ! -f "python-backend/.env" ]; then
    echo "⚙️  创建环境变量文件..."
    cp python-backend/.env.example python-backend/.env
    echo "⚠️  请编辑 python-backend/.env 文件,填入你的 API 密钥:"
    echo "   - OPENAI_API_KEY"
    echo "   - ANTHROPIC_API_KEY"
    echo ""
fi

# Install dependencies
echo "📦 安装依赖..."
if [ ! -d "node_modules" ]; then
    echo "   安装前端依赖 (这可能需要几分钟)..."
    yarn install
fi

if [ ! -d "packages/excalidraw-pdf/node_modules" ]; then
    echo "   安装 PDF 包依赖..."
    cd packages/excalidraw-pdf
    yarn install
    cd ../..
fi

echo "✅ 依赖安装完成"
echo ""

echo "🎉 环境准备完成!"
echo ""
echo "📝 下一步:"
echo "   1. 确保已配置 python-backend/.env 文件"
echo "   2. 启动后端: cd python-backend && pip install -r requirements.txt && uvicorn app.main:app --reload"
echo "   3. 新终端启动前端: yarn start"
echo ""
echo "🌐 访问地址:"
echo "   - 前端: http://localhost:3000"
echo "   - 后端 API 文档: http://localhost:8000/docs"
echo "   - PostgreSQL: localhost:5432"
echo ""
