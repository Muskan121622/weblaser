import os
import json
import uuid
import time
import psycopg2
from qdrant_client import QdrantClient
from qdrant_client.models import Distance, VectorParams, PointStruct
from google import genai
from dotenv import load_dotenv

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
POSTGRES_DSN = os.getenv("POSTGRES_DSN", "postgresql://postgres:postgres@localhost:5432/fast_db")
QDRANT_URL = os.getenv("QDRANT_URL", "http://localhost:6333")
COLLECTION_NAME = "tenders_knowledge_base_gemini"

client = genai.Client(api_key=GEMINI_API_KEY)
qdrant = QdrantClient(url=QDRANT_URL)

def setup_qdrant():
    collections = [c.name for c in qdrant.get_collections().collections]
    if COLLECTION_NAME not in collections:
        qdrant.create_collection(
            collection_name=COLLECTION_NAME,
            vectors_config=VectorParams(size=3072, distance=Distance.COSINE)
        )

def get_db_connection():
    return psycopg2.connect(POSTGRES_DSN)

def create_embedding(text):
    response = client.models.embed_content(
        model="gemini-embedding-2",
        contents=text
    )
    return response.embeddings[0].values

def chunk_text(text, chunk_size=300, overlap=50):
    words = text.split()
    chunks = []
    start = 0
    while start < len(words):
        end = start + chunk_size
        chunk = " ".join(words[start:end])
        chunks.append(chunk)
        start = end - overlap
    return chunks

def ingest_data():
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        with open("tender_details.json", "r", encoding="utf-8") as f:
            tenders = json.load(f)
    except FileNotFoundError:
        print("tender_details.json not found.")
        return

    try:
        with open("pdf_extracted_data.json", "r", encoding="utf-8") as f:
            pdf_data = json.load(f)
    except FileNotFoundError:
        pdf_data = {}

    for t_key, tender in tenders.items():
        tender_id = tender.get("TenderID", "")
        portal = tender.get("Portal", "")
        title = tender.get("TenderTitle", "")
        org = tender.get("OrganizationChain", "")
        
        base_text = f"Tender ID: {tender_id}. Title: {title}. Organization: {org}. Portal: {portal}."
        
        pdf_text = ""
        if tender_id in pdf_data:
            t_pdf = pdf_data[tender_id]
            bidders = t_pdf.get("bids", [])
            if bidders:
                b_text = ", ".join([f"{b['bidderName']} (Value: {b.get('value','')})" for b in bidders])
                pdf_text += f" Bidders: {b_text}."
        
        full_text = base_text + pdf_text
        
        cursor.execute("""
            INSERT INTO documents (tender_id, portal, title, organization, raw_text)
            VALUES (%s, %s, %s, %s, %s)
            ON CONFLICT (tender_id) DO NOTHING
            RETURNING id
        """, (tender_id, portal, title, org, full_text))
        
        res = cursor.fetchone()
        if not res:
            continue
        doc_id = res[0]
        
        chunks = chunk_text(full_text)
        
        for idx, chunk in enumerate(chunks):
            try:
                embedding = create_embedding(chunk)
            except Exception as e:
                if "429" in str(e) or "RESOURCE_EXHAUSTED" in str(e):
                    print("Rate limit hit. Sleeping for 60 seconds...")
                    time.sleep(60)
                    embedding = create_embedding(chunk)
                else:
                    raise e
            time.sleep(0.7)
            vector_id = str(uuid.uuid4())
            
            cursor.execute("""
                INSERT INTO chunks (document_id, chunk_index, chunk_text, token_count, vector_id)
                VALUES (%s, %s, %s, %s, %s)
            """, (doc_id, idx, chunk, len(chunk.split()), vector_id))
            
            qdrant.upsert(
                collection_name=COLLECTION_NAME,
                points=[
                    PointStruct(
                        id=vector_id,
                        vector=embedding,
                        payload={
                            "document_id": doc_id,
                            "tender_id": tender_id,
                            "chunk_index": idx,
                            "text": chunk
                        }
                    )
                ]
            )
            print(f"Upserted chunk {idx} for Tender {tender_id}")

    conn.commit()
    cursor.close()
    conn.close()
    print("Ingestion complete.")

if __name__ == "__main__":
    setup_qdrant()
    ingest_data()
