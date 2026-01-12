const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const connectDB = async () => {
    try {
        await mongoose.connect('mongodb://localhost:27017/wangpan', {
            // Mongoose 6+ 默认开启了这些选项，但为了明确可以写上
            // useNewUrlParser: true,
            // useUnifiedTopology: true,
        });
        console.log('MongoDB connected successfully.');

        // 初始化管理员用户
        const adminUsername = 'xinye';
        const adminPassword = '123456';
        
        const existingUser = await User.findOne({ username: adminUsername });
        if (!existingUser) {
            const hashedPassword = bcrypt.hashSync(adminPassword, 10);
            const adminUser = new User({
                username: adminUsername,
                password: hashedPassword,
                role: 'admin'
            });
            await adminUser.save();
            console.log(`Admin user '${adminUsername}' created successfully.`);
        } else {
            // 如果已存在，确保其角色为管理员
            if (existingUser.role !== 'admin') {
                existingUser.role = 'admin';
                await existingUser.save();
                console.log(`Updated user '${adminUsername}' role to admin.`);
            } else {
                console.log(`Admin user '${adminUsername}' already exists and is admin.`);
            }
        }

    } catch (err) {
        console.error('MongoDB connection error:', err);
        process.exit(1);
    }
};

module.exports = connectDB;
