@echo off
cd /d "%~dp0"
echo Pehli baar: zaroori cheezein install ho rahi hain...
python -m pip install -r requirements.txt
echo.
echo MES Student Diary shuru ho raha hai...
python app.py
pause
