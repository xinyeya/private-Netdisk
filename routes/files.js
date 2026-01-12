const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const File = require('../models/File');
const Share = require('../models/Share');
const User = require('../models/User'); // 引入 User 模型
const moment = require('moment'); 

// 存储限制 (30GB)
const STORAGE_LIMIT = 30 * 1024 * 1024 * 1024;

// 存储配置
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, path.join(__dirname, '../uploads'));
    },
    filename: (req, file, cb) => {
        // 解决中文名乱码问题
        file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + '-' + file.originalname);
    }
});

const upload = multer({ storage: storage });

const requireLogin = (req, res, next) => {
    if (!req.session.userId) {
        return res.status(403).json({ error: '请先登录' });
    }
    next();
};

const requireAdmin = async (req, res, next) => {
    if (!req.session.userId) {
        return res.status(403).json({ error: '请先登录' });
    }
    try {
        const user = await User.findById(req.session.userId);
        if (user && user.role === 'admin') {
            next();
        } else {
            res.status(403).json({ error: '无权操作' });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '服务器错误' });
    }
};

// 上传文件
router.post('/upload', requireLogin, async (req, res, next) => {
    // 检查存储空间
    try {
        const files = await File.find();
        const totalSize = files.reduce((acc, file) => acc + file.size, 0);
        
        // 检查请求头中的内容长度（近似文件大小）
        const contentLength = parseInt(req.headers['content-length'] || 0);

        if (totalSize + contentLength > STORAGE_LIMIT) {
            return res.status(400).json({ success: false, message: '服务器空间不足 (限额 30GB)' });
        }
    } catch (err) {
        console.error('Storage check failed:', err);
        return res.status(500).json({ error: '服务器错误' });
    }
    next();
}, upload.single('file'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: '没有文件上传' });
    }

    try {
        const newFile = new File({
            filename: req.file.filename,
            original_name: req.file.originalname,
            path: req.file.path,
            size: req.file.size,
            mimetype: req.file.mimetype,
            user_id: req.session.userId,
            // 默认24小时后过期，在 Model 中定义了 default，这里不需要显式设置，除非有自定义需求
        });
        await newFile.save();
        res.json({ success: true, message: '上传成功' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '数据库错误' });
    }
});

// 下载文件
router.get('/download/:id', requireLogin, async (req, res) => {
    try {
        const fileId = req.params.id;
        
        // 检查权限：是自己的文件 或者是管理员
        const query = { _id: fileId };
        if (req.session.role !== 'admin') {
            query.user_id = req.session.userId;
        }

        const file = await File.findOne(query);

        if (!file) {
            return res.status(404).send('文件不存在或无权访问');
        }

        res.download(file.path, file.original_name);
    } catch (err) {
        console.error(err);
        res.status(500).send('服务器错误');
    }
});

// 删除文件
router.post('/delete/:id', requireLogin, async (req, res) => {
    const fileId = req.params.id;
    
    try {
        // 检查权限：是自己的文件 或者是管理员
        const query = { _id: fileId };
        if (req.session.role !== 'admin') {
            query.user_id = req.session.userId;
        }
        
        const file = await File.findOne(query);

        if (!file) {
            return res.status(404).json({ success: false, message: '文件不存在' });
        }

        // 删除物理文件
        if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path);
        }
        
        // 删除数据库记录
        await File.deleteOne({ _id: fileId });
        // 删除关联的分享
        await Share.deleteMany({ file_id: fileId });
        
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: '删除失败' });
    }
});

// 批量删除文件
router.post('/batch-delete', requireLogin, async (req, res) => {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ success: false, message: '未选择文件' });
    }

    try {
        const query = { _id: { $in: ids } };
        if (req.session.role !== 'admin') {
            query.user_id = req.session.userId;
        }

        const files = await File.find(query);
        
        if (files.length === 0) {
            return res.status(404).json({ success: false, message: '未找到可删除的文件' });
        }

        // 批量删除物理文件
        files.forEach(file => {
            if (fs.existsSync(file.path)) {
                try {
                    fs.unlinkSync(file.path);
                } catch (e) {
                    console.error('Failed to delete file:', file.path, e);
                }
            }
        });

        // 批量删除数据库记录
        const fileIds = files.map(f => f._id);
        await File.deleteMany({ _id: { $in: fileIds } });
        await Share.deleteMany({ file_id: { $in: fileIds } });

        res.json({ success: true, count: files.length });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: '批量删除失败' });
    }
});

// 延长文件过期时间
router.post('/extend/:id', requireAdmin, async (req, res) => {
    const fileId = req.params.id;
    const { hours } = req.body; // 延长的小时数

    if (!hours || isNaN(hours)) {
        return res.status(400).json({ success: false, message: '无效的时间参数' });
    }

    try {
        const file = await File.findById(fileId);
        if (!file) {
            return res.status(404).json({ success: false, message: '文件不存在' });
        }

        // 如果文件已经过期（但还没被删除），从当前时间开始加
        // 如果没过期，从原过期时间开始加
        const baseTime = file.expire_at > Date.now() ? file.expire_at.getTime() : Date.now();
        file.expire_at = new Date(baseTime + hours * 60 * 60 * 1000);
        
        await file.save();

        res.json({ success: true, new_expire_at: moment(file.expire_at).format('YYYY-MM-DD HH:mm:ss') });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: '操作失败' });
    }
});

// 生成分享链接
router.post('/share/:id', requireLogin, async (req, res) => {
    const fileId = req.params.id;
    
    try {
        // 检查权限：是自己的文件 或者是管理员
        const query = { _id: fileId };
        if (req.session.role !== 'admin') {
            query.user_id = req.session.userId;
        }

        const file = await File.findOne(query);

        if (!file) {
            return res.status(404).json({ success: false, message: '文件不存在' });
        }

        const shareId = uuidv4();
        const share = new Share({
            _id: shareId,
            file_id: file._id
        });
        await share.save();

        const shareLink = `${req.protocol}://${req.get('host')}/files/s/${shareId}`;
        res.json({ success: true, link: shareLink });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: '分享失败' });
    }
});

// 访问分享链接
router.get('/s/:shareId', async (req, res) => {
    const shareId = req.params.shareId;
    
    try {
        // 深度 populate：先 populate file_id，再 populate file_id 中的 user_id
        const share = await Share.findById(shareId).populate({
            path: 'file_id',
            populate: {
                path: 'user_id',
                select: 'username'
            }
        });

        if (!share || !share.file_id) {
            return res.status(404).send('分享链接无效或已过期');
        }

        const file = share.file_id;

        // Debug Logs
        console.log('Share Access:', shareId);
        console.log('File ID:', file._id);
        console.log('File Expire At (Raw):', file.expire_at);
        console.log('File Expire At (Type):', typeof file.expire_at);

        // 格式化大小
        let formattedSize = (file.size / 1024).toFixed(2) + ' KB';
        if (file.size > 1024 * 1024) {
            formattedSize = (file.size / (1024 * 1024)).toFixed(2) + ' MB';
        }
        
        const shareData = {
            id: share._id,
            original_name: file.original_name,
            file_date: moment(file.created_at).format('YYYY-MM-DD HH:mm:ss'),
            expire_date: file.expire_at ? moment(file.expire_at).format('YYYY-MM-DD HH:mm:ss') : '永久',
            is_expired: file.expire_at ? moment().isAfter(file.expire_at) : false,
            sharer: (file.user_id && file.user_id.username) ? file.user_id.username : '未知用户'
        };

        console.log('Share Data:', shareData);

        res.render('share', { 
            share: shareData, 
            formattedSize: formattedSize 
        });
    } catch (err) {
        console.error(err);
        res.status(500).send('服务器错误');
    }
});

// 下载分享文件
router.get('/s/download/:shareId', async (req, res) => {
    const shareId = req.params.shareId;
    
    try {
        const share = await Share.findById(shareId).populate('file_id');

        if (!share || !share.file_id) {
            return res.status(404).send('文件不存在');
        }

        const file = share.file_id;
        res.download(file.path, file.original_name);
    } catch (err) {
        console.error(err);
        res.status(500).send('服务器错误');
    }
});

module.exports = router;
