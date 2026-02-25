"""
AI Service for text processing
Integrates with OpenAI and Anthropic APIs
"""

import os
from openai import AsyncOpenAI
from anthropic import AsyncAnthropic
from typing import Optional


class AIService:
    def __init__(self):
        self.openai_client = AsyncOpenAI(
            api_key=os.getenv("OPENAI_API_KEY")
        )
        self.anthropic_client = AsyncAnthropic(
            api_key=os.getenv("ANTHROPIC_API_KEY")
        )

    async def summarize(
        self,
        text: str,
        max_length: int = 200,
        language: str = "中文"
    ) -> str:
        """
        Generate a concise summary of the text
        """
        prompt = f"""请用简洁的{language}总结以下内容,不超过{max_length}字:

{text}

摘要:"""

        try:
            response = await self.openai_client.chat.completions.create(
                model="gpt-4o-mini",  # Cost-effective model
                messages=[{"role": "user", "content": prompt}],
                max_tokens=max_length,
                temperature=0.3,
            )

            return response.choices[0].message.content.strip()
        except Exception as e:
            raise Exception(f"Summarization failed: {str(e)}")

    async def question_answer(
        self,
        context: str,
        question: str,
        language: str = "中文"
    ) -> str:
        """
        Answer a question based on the provided context
        """
        prompt = f"""根据以下上下文回答问题:

上下文:
{context}

问题: {question}

请用简洁清晰的{language}回答:"""

        try:
            response = await self.openai_client.chat.completions.create(
                model="gpt-4o",  # Better reasoning for Q&A
                messages=[{"role": "user", "content": prompt}],
                max_tokens=500,
                temperature=0.5,
            )

            return response.choices[0].message.content.strip()
        except Exception as e:
            raise Exception(f"Q&A failed: {str(e)}")

    async def translate(
        self,
        text: str,
        target_language: str = "中文",
        context: Optional[str] = None
    ) -> str:
        """
        Translate text with context awareness
        Uses Claude for better translation quality
        """
        context_hint = f"\n\n背景信息: {context}" if context else ""

        prompt = f"""请将以下英文翻译成{target_language},要求:
1. 结合专业领域术语准确翻译
2. 保持学术/专业语境
3. 流畅自然的表达{context_hint}

原文:
{text}

译文:"""

        try:
            response = await self.anthropic_client.messages.create(
                model="claude-3-5-sonnet-20241022",
                max_tokens=1000,
                messages=[{"role": "user", "content": prompt}],
            )

            return response.content[0].text.strip()
        except Exception as e:
            raise Exception(f"Translation failed: {str(e)}")


# Singleton instance
ai_service = AIService()
