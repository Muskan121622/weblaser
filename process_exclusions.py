import pandas as pd
import json

def main():
    file_path = "EXCLUSIONS (1).xlsx"
    try:
        df = pd.read_excel(file_path)
    except Exception as e:
        print(f"Error reading {file_path}: {e}")
        return

    exclusions = {}
    
    for col in df.columns:
        # Get non-null, non-empty, stripped lowercase keywords for each column
        keywords = df[col].dropna().astype(str).str.strip().str.lower().tolist()
        keywords = [k for k in keywords if k]
        # Only add to the dictionary if the column has keywords
        if keywords:
            exclusions[col.lower()] = keywords

    # Save to JSON
    out_file = "exclusions.json"
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(exclusions, f, indent=4)
    
    print(f"Successfully generated {out_file} with {len(exclusions)} categories.")

if __name__ == "__main__":
    main()
