import os
import google.generativeai as genai
from dotenv import load_dotenv

load_dotenv()
GEMINI_API_KEY = "AIzaSyBHWq3WV1oyTy9jwmIVFq-ZiIDhhOrmkog"

try:
    genai.configure(api_key=GEMINI_API_KEY)
    model = genai.GenerativeModel('gemini-1.5-pro-latest')
    response = model.generate_content("Hello")
    print("SUCCESS: Chat works! Output:", response.text)
except Exception as e:
    print("FAILED:", str(e))
