MES STUDENT DIARY  -  chalane ke steps
=======================================

1) Is zip ko extract karo. Folder ka naam "mes_diary" rakho aur C: drive mein rakho
   (C:\mes_diary). Andar app.py, START.bat, static, templates wagairah dikhni chahiye.

2) Firebase se download hui PRIVATE KEY file (naam: mes-student-diary-firebase-adminsdk-....json)
   ko isi folder mein copy karo, jahan app.py hai.
   (Ye file kisi ko mat bhejna.)

3) START.bat par double-click karo.
   - Pehli baar kuch cheezein install hongi (1-2 minute).
   - Phir likha aayega: "Chrome mein ye kholo: http://localhost:5000"
   - Ye kaali window band mat karna. Band karne par website band ho jati hai.

4) Chrome mein ye kholo:   http://localhost:5000
   (127.0.0.1 mat likhna, sirf localhost.)

5) "Continue with Google" dabao aur new.muhammad001@gmail.com se login karo.
   Aap khud Head Minister ban jaoge.

Dobara chalane ke liye: sirf START.bat par double-click.
Data (members, messages) Firebase mein rehta hai, laptop band hone par bhi safe hai.

Koi error aaye to kaali window ka screenshot bhej do.

Notes:
- Photos/documents abhi laptop ke "uploads" folder mein save hote hain.
  Online (Render) par daalne par inhe Firebase Storage par shift karna hoga.
- Notification ke liye pehli baar login par "Turn on" dabao aur Allow karo.


--- UPDATE 2 (tez wala version, rules naye hain) ---
Ab messages seedha Firebase se aate-jate hain (fatafat, realtime).
Isliye EK BAAR Firebase mein Rules lagane padenge:
  1) Notepad mein firestore.rules.txt kholo, sab kuch copy karo (Ctrl+A, Ctrl+C).
  2) Firebase > Firestore Database > upar "Rules" tab.
  3) Purana sab mita do (Ctrl+A) aur paste karo (Ctrl+V). "Publish" dabao.
Rules ke bina website data nahi dikhayegi.
