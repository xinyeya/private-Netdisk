const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const connectDB = require('./db/database');
const cron = require('node-cron');
const File = require('./models/File');
const Share = require('./models/Share');

const app = express();
const PORT = process.env.PORT || 3001;

// 连接数据库
connectDB();

// 配置视图引擎
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// 中间件
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Session 配置
app.use(session({
    secret: 'wangpan_secret_key_123456',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000 } // 24 hours
}));

// 确保 uploads 目录存在
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { mode: 0o755 });
}

// 定时任务：每分钟检查一次过期文件
cron.schedule('* * * * *', async () => {
    try {
        const now = new Date();
        const expiredFiles = await File.find({ expire_at: { $lt: now } });

        if (expiredFiles.length > 0) {
            console.log(`Found ${expiredFiles.length} expired files. Cleaning up...`);
            
            for (const file of expiredFiles) {
                // 删除物理文件
                if (fs.existsSync(file.path)) {
                    try {
                        fs.unlinkSync(file.path);
                    } catch (e) {
                        console.error(`Failed to delete file ${file.path}:`, e);
                    }
                }
            }

            const expiredIds = expiredFiles.map(f => f._id);
            
            // 删除数据库记录
            await File.deleteMany({ _id: { $in: expiredIds } });
            await Share.deleteMany({ file_id: { $in: expiredIds } });
            
            console.log('Cleanup completed.');
        }
    } catch (err) {
        console.error('Error in cleanup cron job:', err);
    }
});

// 路由引入
const authRoutes = require('./routes/auth');
const indexRoutes = require('./routes/index');
const fileRoutes = require('./routes/files');

app.use('/', indexRoutes);
app.use('/auth', authRoutes);
app.use('/files', fileRoutes);

// 启动服务器
app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
