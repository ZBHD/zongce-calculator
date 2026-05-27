const OpenAI = require('openai');

const SYSTEM_PROMPT = `请以 JSON 格式输出结果。你是一个专业的高校综合测评规则解析助手。
用户会提供一份综测评价办法的文档文本，你需要从中提取所有指标分类和评分规则。

请严格按照以下 JSON 格式输出，不要输出任何其他内容：
{
  "categories": [
    { "name": "一级分类名", "level": 1, "sort_order": 1 },
    { "name": "二级分类名", "level": 2, "parent_name": "一级分类名", "sort_order": 1 }
  ],
  "metrics": [
    {
      "category_name": "所属二级分类名（若无二级则填一级分类名）",
      "name": "指标名称",
      "description": "简要说明（可为空字符串）",
      "score_type": "fixed",
      "score_value": 4,
      "max_score": 4,
      "score_config": null,
      "is_deduction": false,
      "is_one_time": true,
      "requires_proof": true
    },
    {
      "category_name": "竞赛类指标",
      "name": "国家级竞赛获奖",
      "description": "团队赛取前7名成员计分，个人赛全额计分",
      "score_type": "tiered",
      "score_value": 10,
      "max_score": 10,
      "score_config": {
        "national": { "一等奖": 10, "二等奖": 9, "三等奖": 8, "参与": 4 },
        "provincial": { "一等奖": 8, "二等奖": 7, "三等奖": 6, "参与": 3 },
        "city": { "一等奖": 6, "二等奖": 5, "三等奖": 4, "参与": 2 },
        "school": { "一等奖": 5, "二等奖": 4, "三等奖": 3, "参与": 1 }
      },
      "is_deduction": false,
      "is_one_time": false,
      "requires_proof": true
    }
  ]
}

score_type 说明：
- fixed：固定分值，score_value 为具体分数，score_config 为 null
- tiered：分档计分，score_value 填最高档分数，score_config 必须填写结构化分档数据
- formula：公式计算（如课程平均分×50%），score_value 填 0，score_config 为 null，description 中说明公式

score_config 格式说明（仅 tiered 类型需要）：
- 按级别组织，常用级别：national（国家级）、provincial（省级）、city（市级）、school（校级）、college（院级）
- 每个级别下按奖项等级组织，键名使用中文：一等奖、二等奖、三等奖、参与
- 示例：{ "national": { "一等奖": 10, "二等奖": 8 }, "provincial": { "一等奖": 6, "二等奖": 4 } }

is_deduction：true 表示扣分项，false 表示加分项
is_one_time：true 表示只能获得一次（如证书类），false 表示可多次累加
requires_proof：true 表示需要上传证明材料`;

/**
 * 调用 DeepSeek API 解析文档文本，返回结构化指标数据
 * @param {string} documentText 文档纯文本
 * @returns {Promise<{categories: Array, metrics: Array}>}
 */
async function parseMetricsFromText(documentText) {
  if (!process.env.DEEPSEEK_API_KEY) {
    throw new Error('DEEPSEEK_API_KEY 未配置');
  }

  const client = new OpenAI({
    apiKey: process.env.DEEPSEEK_API_KEY,
    baseURL: 'https://api.deepseek.com',
    timeout: 120000, // 2分钟超时
  });

  console.log('[deepseekService] Calling API with text length:', documentText.length);

  try {
    const response = await client.chat.completions.create({
      model: 'deepseek-chat',
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `请解析以下综测评价办法文档：\n\n${documentText}` },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
    });

    console.log('[deepseekService] API response received, usage:', response.usage);

    const content = response.choices[0].message.content;
    if (!content) {
      throw new Error('AI 返回空内容');
    }

    const parsed = JSON.parse(content);

    if (!parsed.categories || !parsed.metrics) {
      throw new Error('AI 返回格式不符合预期');
    }

    console.log('[deepseekService] Parsed:', parsed.categories.length, 'categories,', parsed.metrics.length, 'metrics');
    return parsed;
  } catch (e) {
    console.error('[deepseekService] API error:', e.message, e.status, e.code);
    throw e;
  }
}

module.exports = { parseMetricsFromText };