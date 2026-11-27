@echo off
rem Starts the Ashfall game server and opens the game. Keep this window open while you play.
cd /d "%~dp0"
start "" http://localhost:8123
python -m http.server 8123
