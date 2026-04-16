import { GoogleGenerativeAI } from "@google/generative-ai";
import dotenv from "dotenv";

dotenv.config();

async function listModels() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("Please set GEMINI_API_KEY in your .env file");
    return;
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  
  try {
    // Note: listModels is part of the v1/v1beta API but exposed differently in some SDK versions
    // We'll try to fetch it directly or via the genAI instance if supported
    console.log("Fetching available models for your API key...");
    
    // In newer SDKs, you might need to use the fetch API or a specific client
    // For this diagnostic, we'll try the standard approach
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
    const data = await response.json();
    
    if (data.models) {
      console.log("\nAvailable Models:");
      data.models.forEach(m => {
        console.log(`- ${m.name.split('/').pop()} (${m.supportedGenerationMethods.join(', ')})`);
      });
    } else {
      console.log("No models found or error in response:", data);
    }
  } catch (e) {
    console.error("Failed to list models:", e.message);
  }
}

listModels();
