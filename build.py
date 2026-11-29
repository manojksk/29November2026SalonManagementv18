#!/usr/bin/env python3
"""Build salon-manager-remote.html from app-remote.jsx (+ v16 tailwind css + theme.css)."""
import subprocess, os, sys, re
SRC='/home/claude/v18/src'; OUT='/home/claude/v18/build'
app=open(f'{SRC}/app-remote.jsx').read()
entry = "import React from 'react';\nimport { createRoot } from 'react-dom/client';\n" + app + "\ncreateRoot(document.getElementById('root')).render(<App />);\n"
open(f'{OUT}/entry.jsx','w').write(entry)
env=dict(os.environ, NODE_PATH='/opt/npm-tools/node_modules')
r=subprocess.run(['/opt/npm-tools/node_modules/.bin/esbuild',f'{OUT}/entry.jsx','--bundle','--minify','--format=iife','--jsx=transform',
  '--define:process.env.NODE_ENV="production"','--target=es2019','--log-level=warning',f'--outfile={OUT}/app.js','--resolve-extensions=.jsx,.js'],
  env=env,cwd='/opt/npm-tools',capture_output=True,text=True)
if r.returncode: print(r.stderr); sys.exit(1)
if r.stderr.strip(): print(r.stderr)
js=open(f'{OUT}/app.js').read().replace('</script','<\\/script')
css=open(f'{SRC}/tailwind-v16.css').read()
theme=open(f'{SRC}/theme.css').read() if os.path.exists(f'{SRC}/theme.css') else ''
fonts='<link rel="preconnect" href="https://fonts.googleapis.com" />\n<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Sora:wght@500;600;700&display=swap" />\n' if theme else ''
html=f'<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="UTF-8" />\n<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n<title>Salon Manager</title>\n{fonts}<style>\n{css}\n</style>\n<style>\n{theme}\n</style>\n</head><body><div id="root"></div><script>{js}</script></body></html>\n'
open(f'{OUT}/salon-manager-remote.html','w').write(html)
print('built', len(html), 'bytes')
