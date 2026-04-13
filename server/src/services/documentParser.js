const mammoth = require('mammoth');
const pdfParse = require('pdf-parse');
const path = require('path');

/**
 * 从文件路径提取纯文本
 * @param {string} filePath 绝对路径
 * @param {string} originalName 原始文件名（用于判断扩展名）
 * @returns {Promise<string>} 提取的纯文本
 */
async function extractText(filePath, originalName) {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.docx') {
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value;
  }
  if (ext === '.pdf') {
    const fs = require('fs');
    const buffer = fs.readFileSync(filePath);
    const result = await pdfParse(buffer);
    return result.text;
  }
  throw new Error(`不支持的文件格式：${ext}`);
}

module.exports = { extractText };