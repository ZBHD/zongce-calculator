'use strict';

const path = require('path');
const pool = require('../config/db');
const { originalNameForPreview } = require('../services/imagePreview');

function sameValue(a, b) {
  return a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);
}

function canAccessUploadScope(viewer, owner, managedClasses = []) {
  if (!viewer || !owner) return false;
  if (sameValue(viewer.id, owner.user_id)) return true;
  if (viewer.role === 'school_admin') return true;
  if (viewer.role === 'college_admin') return sameValue(viewer.college_id, owner.college_id);
  if (viewer.role === 'class_committee') {
    return sameValue(viewer.college_id, owner.college_id) && viewer.class_name && viewer.class_name === owner.class_name;
  }
  if (viewer.role === 'counselor') {
    return sameValue(viewer.college_id, owner.college_id) && managedClasses.includes(owner.class_name);
  }
  return false;
}

async function requireUploadAccess(req, res, next) {
  const rawName = req.path.replace(/^\//, '');
  let filename;
  try { filename = decodeURIComponent(rawName); } catch { return res.status(400).json({ success: false, message: '文件路径无效' }); }
  const resolved = path.resolve(filename);
  if (!filename || filename !== path.basename(filename) || resolved !== path.resolve('.', filename)) {
    return res.status(403).json({ success: false, message: '禁止访问' });
  }

  try {
    // 预览图整体复用原件的权限判定：xxx.png.prev.jpg 按 xxx.png 查归属，
    // 否则审核人请求预览图会因「查不到这条记录」被 404 拦掉。
    const lookupName = originalNameForPreview(filename) || filename;
    const [[owner]] = await pool.query(
      `SELECT f.user_id, u.college_id, u.class_name
       FROM file_uploads f JOIN users u ON u.id=f.user_id
       WHERE f.filename=?`, [lookupName]
    );
    if (!owner) return res.status(404).json({ success: false, message: '文件不存在' });

    let managedClasses = [];
    if (req.user.role === 'counselor') {
      const [rows] = await pool.query(
        'SELECT class_name FROM counselor_classes WHERE counselor_id=? AND (college_id=? OR college_id IS NULL)',
        [req.user.id, req.user.college_id ?? null]
      );
      managedClasses = rows.map(row => row.class_name);
    }
    if (!canAccessUploadScope(req.user, owner, managedClasses)) {
      return res.status(403).json({ success: false, message: '无权访问该文件' });
    }
    next();
  } catch (error) {
    console.error('[uploads] access check failed:', error.message);
    res.status(500).json({ success: false, message: '文件访问失败' });
  }
}

module.exports = { canAccessUploadScope, requireUploadAccess };
