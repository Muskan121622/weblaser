from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import os
import psycopg2
from qdrant_client import QdrantClient
from google import genai
from dotenv import load_dotenv

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
POSTGRES_DSN = os.getenv("POSTGRES_DSN", "postgresql://postgres:postgres@localhost:5432/fast_db")
QDRANT_URL = os.getenv("QDRANT_URL", "http://localhost:6333")
COLLECTION_NAME = "tenders_knowledge_base_gemini"

app = FastAPI(title="Tender Semantic Search API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

client = genai.Client(api_key=GEMINI_API_KEY)
qdrant = QdrantClient(url=QDRANT_URL)

def get_db_connection():
    return psycopg2.connect(POSTGRES_DSN)

class SearchRequest(BaseModel):
    question: str
    top_k: int = 5

@app.post("/search")
def search_tenders(req: SearchRequest):
    if not req.question:
        raise HTTPException(status_code=400, detail="Question cannot be empty")
        
    try:
        response = client.models.embed_content(
            model="gemini-embedding-2",
            contents=req.question
        )
        question_embedding = response.embeddings[0].values
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Gemini Error: {str(e)}")

    try:
        results = qdrant.search(
            collection_name=COLLECTION_NAME,
            query_vector=question_embedding,
            limit=req.top_k
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Qdrant Error: {str(e)}")

    if not results:
        return {"answer": "No relevant tenders found.", "tenders": []}

    chunks_text = []
    tender_ids = set()
    
    for res in results:
        payload = res.payload
        chunks_text.append(payload.get("text", ""))
        tender_ids.add(payload.get("tender_id"))

    conn = get_db_connection()
    cursor = conn.cursor()
    tenders_data = []
    if tender_ids:
        placeholders = ','.join(['%s'] * len(tender_ids))
        cursor.execute(f"SELECT tender_id, portal, title, organization, raw_text FROM documents WHERE tender_id IN ({placeholders})", list(tender_ids))
        for row in cursor.fetchall():
            tenders_data.append({
                "tender_id": row[0],
                "portal": row[1],
                "title": row[2],
                "organization": row[3],
                "raw_text": row[4]
            })
    cursor.close()
    conn.close()

    context = "\n\n---\n\n".join(chunks_text)
    prompt = f"""You are a helpful tender data assistant.
Answer the user's question using ONLY the provided context from the scraped tenders.
If the answer is not in the context, say "I don't have that information in the current database."
Cite the specific Tender ID if applicable.

Context:
{context}

Question: {req.question}
"""
    
    try:
        chat_response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt
        )
        answer = chat_response.text
    except Exception as e:
        answer = "Could not generate answer. Gemini Error: " + str(e)

    return {
        "question": req.question,
        "answer": answer,
        "tenders": tenders_data
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
