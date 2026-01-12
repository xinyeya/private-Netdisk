const mongoose = require('mongoose');

const shareSchema = new mongoose.Schema({
    _id: {
        type: String, // 使用 UUID 作为主键
        required: true
    },
    file_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'File',
        required: true
    },
    created_at: {
        type: Date,
        default: Date.now
    }
});

module.exports = mongoose.model('Share', shareSchema);
