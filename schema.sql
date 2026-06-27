CREATE TABLE IF NOT EXISTS documents (
    id SERIAL PRIMARY KEY,
    tender_id TEXT UNIQUE NOT NULL,
    file_name TEXT,
    source_url TEXT,
    portal TEXT,
    title TEXT,
    organization TEXT,
    raw_text TEXT,
    metadata JSONB,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chunks (
    id SERIAL PRIMARY KEY,
    document_id INT REFERENCES documents(id) ON DELETE CASCADE,
    chunk_index INT,
    chunk_text TEXT,
    token_count INT,
    vector_id TEXT UNIQUE,
    metadata JSONB,
    created_at TIMESTAMP DEFAULT NOW()
);
