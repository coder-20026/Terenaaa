import * as pdfjsLib from 'pdfjs-dist';
import mammoth from 'mammoth';
import { extractTextWithAI } from '@/src/services/aiService';

// Set worker path for pdfjs
const PDFJS_VERSION = '5.7.284'; 
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`;

export async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const base64String = reader.result as string;
      const base64Data = base64String.split(',')[1];
      resolve(base64Data);
    };
    reader.onerror = error => reject(error);
  });
}

export async function extractTextFromPDF(file: File): Promise<string> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;
    let fullText = '';
    
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item: any) => item.str || '')
        .join(' ');
      fullText += pageText + '\n';
    }
    
    return fullText;
  } catch (error) {
    console.error("PDF Extraction Error:", error);
    throw new Error('Failed to extract text from PDF locally.');
  }
}

export async function extractTextFromDocx(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return result.value;
}

export async function extractTextFromFile(file: File): Promise<{ title: string, content: string }> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const fileSizeInMB = file.size / (1024 * 1024);
  
  // For small files (< 3MB), use AI directly for superior quality (OCR, Hindi/Gujarati support)
  if (fileSizeInMB < 3 && (extension === 'pdf' || extension === 'docx')) {
    try {
      const base64 = await fileToBase64(file);
      const content = await extractTextWithAI(base64, file.type || 'application/pdf');
      if (content && content.trim().length > 10) {
        return { title: file.name, content: content.trim() };
      }
    } catch (e) {
      console.warn("AI extraction failed, falling back to local library:", e);
    }
  }

  // Fallback / Large File / Text Extraction
  let content = '';
  if (extension === 'pdf') {
    content = await extractTextFromPDF(file);
  } else if (extension === 'docx') {
    content = await extractTextFromDocx(file);
  } else if (extension === 'txt') {
    content = await file.text();
  } else {
    throw new Error('Unsupported file type. Please upload PDF, DOCX, or TXT.');
  }

  return {
    title: file.name,
    content: content.trim()
  };
}
