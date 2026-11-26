@echo off
rem Startet Familarium (http://127.0.0.1:4800). Das Browserfenster oeffnet sich von selbst.
rem Dieses Fenster offen lassen, solange die App benutzt wird; zum Beenden schliessen.
cd /d "%~dp0"
title Familarium - zum Beenden dieses Fenster schliessen
call npm start
pause
