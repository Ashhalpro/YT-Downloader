const express = require('express');
const path = require('path');
const { spawn, exec } = require('child_process');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let currentProgress = { percent: 0, downloaded: '0MB', total: '0MB' };
let activeProcess = null;
let wasCanceled = false;

app.get('/progress', (req, res) => {
    res.json(currentProgress);
});

app.post('/cancel', (req, res) => {
    if (activeProcess && activeProcess.pid) {
        console.log(`🛑 Stopping process tree for PID: ${activeProcess.pid}`);
        wasCanceled = true;
        
        // Force fully terminates the entire parent and child process tree in Windows
        exec(`taskkill /pid ${activeProcess.pid} /T /F`, (err) => {
            if (err) console.log("Process closure warning handled.");
            activeProcess = null;
        });
        
        return res.json({ status: 'terminated' });
    }
    res.json({ status: 'no active task running' });
});

app.post('/download', (req, res) => {
    let { url, format } = req.body;
    if (!url) return res.status(400).json({ error: 'YouTube URL is required' });

    currentProgress = { percent: 0, downloaded: '0MB', total: '0MB' };
    wasCanceled = false;

    const fileExt = format === 'mp3' ? 'mp3' : 'mp4';
    const outputFilename = `download_${Date.now()}.${fileExt}`;
    const outputPath = path.join(__dirname, 'public', outputFilename);

    const formatArg = format === 'mp3'
        ? ['-x', '--audio-format', 'mp3']
        : ['-f', 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]'];

    activeProcess = spawn(path.join(__dirname, 'yt-dlp.exe'), [
        '--ffmpeg-location', __dirname,
        ...formatArg,
        url,
        '-o', outputPath
    ]);

    activeProcess.stdout.on('data', (data) => {
        const line = data.toString();
        if (line.includes('[download]') && line.includes('%')) {
            const matchPercent = line.match(/(\d+\.\d+)%/);
            const matchSize = line.match(/of\s+(\d+\.\d+\s*[KMG]iB|[KMG]B)/i);
            if (matchPercent) {
                currentProgress.percent = parseFloat(matchPercent[1]);
                if (matchSize) {
                    currentProgress.total = matchSize[1];
                    const totalNum = parseFloat(matchSize[1]);
                    const currentCalculated = ((totalNum * currentProgress.percent) / 100).toFixed(1);
                    const unit = matchSize[1].replace(/[\d.\s]/g, '');
                    currentProgress.downloaded = `${currentCalculated}${unit}`;
                }
            }
        }
    });

    activeProcess.on('close', (code) => {
        activeProcess = null;
        if (wasCanceled) {
            return res.status(499).json({ error: 'Download aborted by user' });
        }
        if (code !== 0) {
            return res.status(500).json({ error: 'Download worker tracking crashed' });
        }
        res.json({ downloadUrl: `/${outputFilename}` });
    });
});

app.listen(PORT, () => console.log(`Server tree supervisor active at http://localhost:${PORT}`));