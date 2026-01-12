const express = require('express');
const router = express.Router();
const File = require('../models/File');
const moment = require('moment');

// 中间件：检查登录
const requireLogin = (req, res, next) => {
    if (!req.session.userId) {
        return res.redirect('/auth/login');
    }
    next();
};

// 主页：文件列表
router.get('/', requireLogin, async (req, res) => {
    try {
        const userId = req.session.userId;
        const isAdmin = req.session.role === 'admin';
        
        let files;
        if (isAdmin) {
            // 管理员查看所有文件，并关联用户信息
            files = await File.find().sort({ created_at: -1 }).populate('user_id', 'username');
        } else {
            // 普通用户查看自己的文件
            files = await File.find({ user_id: userId }).sort({ created_at: -1 });
        }
        
        // 格式化大小和时间
        const filesData = files.map(file => {
            const fileObj = file.toObject();
            fileObj.formattedSize = (file.size / 1024).toFixed(2) + ' KB';
            if (file.size > 1024 * 1024) {
                fileObj.formattedSize = (file.size / (1024 * 1024)).toFixed(2) + ' MB';
            }
            fileObj.formattedDate = moment(file.created_at).format('YYYY-MM-DD HH:mm:ss');
            // 格式化过期时间
            if (file.expire_at) {
                fileObj.expireTime = moment(file.expire_at).format('YYYY-MM-DD HH:mm:ss');
                fileObj.isExpired = moment().isAfter(file.expire_at);
            } else {
                fileObj.expireTime = '永久';
                fileObj.isExpired = false;
            }

            // 如果是管理员，确保 user_id 对象存在且包含 username
            if (isAdmin && file.user_id && file.user_id.username) {
                fileObj.uploader = file.user_id.username;
            } else {
                fileObj.uploader = '未知';
            }
            return fileObj;
        });

        res.render('index', { 
            user: req.session.username, 
            role: req.session.role,
            files: filesData 
        });
    } catch (err) {
        console.error(err);
        res.status(500).send('服务器错误');
    }
});

module.exports = router;
