const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const File = require('../models/File');
const Share = require('../models/Share');
const fs = require('fs');

// 中间件：检查管理员权限
const requireAdmin = async (req, res, next) => {
    if (!req.session.userId) {
        return res.redirect('/auth/login');
    }
    try {
        const user = await User.findById(req.session.userId);
        if (user && user.role === 'admin') {
            next();
        } else {
            res.status(403).send('无权访问');
        }
    } catch (err) {
        console.error(err);
        res.status(500).send('服务器错误');
    }
};

// 登录页面
router.get('/login', (req, res) => {
    res.render('login', { error: null });
});

// 登录处理
router.post('/login', async (req, res) => {
    const { username, password } = req.body;
    
    try {
        const user = await User.findOne({ username });

        if (user && bcrypt.compareSync(password, user.password)) {
            req.session.userId = user._id; // MongoDB 使用 _id
            req.session.username = user.username;
            req.session.role = user.role; // 存储角色
            res.redirect('/');
        } else {
            res.render('login', { error: '用户名或密码错误' });
        }
    } catch (err) {
        console.error(err);
        res.render('login', { error: '登录失败，请重试' });
    }
});

// 管理员添加用户页面
router.get('/add-user', requireAdmin, (req, res) => {
    res.render('add-user', { user: req.session.username, error: null, success: null });
});

// 管理员添加用户处理
router.post('/add-user', requireAdmin, async (req, res) => {
    const { username, password } = req.body;
    
    if (!username || !password) {
        return res.render('add-user', { user: req.session.username, error: '用户名和密码不能为空', success: null });
    }

    try {
        const existingUser = await User.findOne({ username });
        if (existingUser) {
            return res.render('add-user', { user: req.session.username, error: '用户名已存在', success: null });
        }

        const hashedPassword = bcrypt.hashSync(password, 10);
        const newUser = new User({
            username,
            password: hashedPassword,
            role: 'user' // 默认为普通用户
        });
        await newUser.save();
        res.render('add-user', { user: req.session.username, error: null, success: `用户 ${username} 添加成功` });
    } catch (err) {
        console.error(err);
        res.render('add-user', { user: req.session.username, error: '添加失败，请重试', success: null });
    }
});

// 管理员用户列表页面
router.get('/users', requireAdmin, async (req, res) => {
    try {
        const users = await User.find().sort({ created_at: -1 });
        res.render('users', { user: req.session.username, users: users, role: req.session.role });
    } catch (err) {
        console.error(err);
        res.status(500).send('服务器错误');
    }
});

// 管理员删除用户
router.post('/users/delete/:id', requireAdmin, async (req, res) => {
    const userId = req.params.id;
    
    // 防止删除自己
    if (userId === req.session.userId) {
        return res.status(400).json({ success: false, message: '不能删除当前登录的管理员账号' });
    }

    try {
        // 1. 查找用户的所有文件
        const files = await File.find({ user_id: userId });
        
        // 2. 删除物理文件
        files.forEach(file => {
            if (fs.existsSync(file.path)) {
                try {
                    fs.unlinkSync(file.path);
                } catch (e) {
                    console.error('Failed to delete file:', file.path, e);
                }
            }
        });

        // 3. 获取所有文件ID
        const fileIds = files.map(f => f._id);

        // 4. 删除数据库中的文件记录
        await File.deleteMany({ user_id: userId });

        // 5. 删除关联的分享记录
        await Share.deleteMany({ file_id: { $in: fileIds } });

        // 6. 删除用户
        await User.findByIdAndDelete(userId);

        res.json({ success: true, message: '用户及其文件已删除' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: '删除用户失败' });
    }
});

// 登出
router.get('/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/auth/login');
});

module.exports = router;
