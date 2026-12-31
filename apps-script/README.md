# ToraDelia – Gmail / Apps Script integration

The kiosk does not connect to SMTP. It sends selected files to this Google Apps Script Web App, and the script sends the model-request emails from the Gmail account that owns the Apps Script project. The same Web App receives and tracks model replies.

## One-time setup

1. Open the Apps Script project attached to the Gmail account that should send model-request emails and receive model replies.
2. Replace the existing combined script with \`ToraDelia_Combined_Mail_Transcription.gs\`. Keep the original \`PARENT_FOLDER_ID\` and the existing Word-email workflow.
3. In Apps Script, open **Project Settings → Script Properties** and create:
   - Property: `TORADELIA_INTEGRATION_TOKEN`
   - Value: the same random secret (at least 32 characters) that you will save in ToraDelia's Transcription settings.
4. Run `installTranscriptionReplyTrigger` once and approve Gmail, Drive and Script Properties permissions. It checks model replies every five minutes.
5. Deploy → **Manage deployments** → select the existing Web App → Edit → choose **New version** → Deploy. Keep **Execute as: Me** and **Who has access: Anyone**. Updating the editor code alone does not update an already deployed Web App.
6. Copy the deployed `/exec` URL and paste it into ToraDelia → Admin → Transcription → Google Apps Script Web App. Paste the same secret token in the adjacent shared-key field.
7. In ToraDelia, enter the four destination addresses (where each model request should be sent) and, separately, the four reply **From** addresses (the addresses from which result attachments will arrive).
8. On each transcription request, ToraDelia sends only the selected model's destination address in `recipient`. It separately sends the four reply-sender addresses from the dedicated settings fields.
9. Apps Script stores the reply-sender addresses in Script Properties; no email address needs to be hard-coded in the script. After the first request, run `testTranscriptionConfiguration` to verify they were received.

## Email sending

- ToraDelia sends a JSON POST with `action: send`; the selected files are included as Base64 attachments in that JSON body.
- The Web App reads the JSON from `e.postData.contents`. An older deployed script that reads only `e.parameter.action` misses the upload and may run the old `emails` scan instead of sending the audio.
- Apps Script validates the shared token, student ID, request UUID, file extensions and 20MB total limit.
- \`GmailApp.sendEmail\` sends the attachments from the Gmail account that owns the script.
- Outbound requests send the attached files with an empty subject and body.
- Handwriting scans are staged on the kiosk. After confirmation, `action: scan-submit` sends the reviewed PDF as an email attachment, then archives it in the student’s Drive folder after Gmail accepts the send. The settings check uses `action: scan-check` to verify the Web App version and token without sending mail.
- The audio reply processor uses the student's 9-digit ID in the attachment filename. The handwriting service writes its results directly to the student's Drive folder. The kiosk groups those files by document name and version suffix.

## Reply sender addresses

The four reply sender addresses are entered in ToraDelia under the separate **Reply sender addresses** section. They are independent of the four destination addresses used to send requests. ToraDelia sends only the selected destination address in `recipient`, while the four reply **From** addresses are sent separately and stored by Apps Script in the `TORADELIA_TRANSCRIPTION_REPLY_SENDERS` Script Property. Enter the exact **From** address shown on an actual model reply.

## Important

- The Apps Script Web App URL is used for both outgoing email submission and status polling.
- The shared token is stored locally by ToraDelia and in Apps Script Script Properties. The canonical property name is `TORADELIA_INTEGRATION_TOKEN`; the script also accepts the earlier spelling with a space (`TOR ADELIA_INTEGRATION_TOKEN`) for compatibility. Do not commit the real token into GitHub.
- If the kiosk times out, check the Apps Script execution log for `ToraDelia mail send started` and `ToraDelia mail send completed`. A timeout does not prove that Gmail failed to send; check the Gmail Sent folder before retrying.
- Local-only student folders on the kiosk PC cannot be written to by Google's cloud Apps Script. Returned files are saved in the Google Drive student folder named by ID for local-only searches. Drive-backed student folders are routed to the original Drive folder.
- The existing Word attachment processing workflow remains in this combined script.
- Compatibility with the older Web App commands is retained: `?action=emails`, `?action=transcriptions`, `?action=all` and `?action=ping`. These do not replace the JSON `action: send` endpoint.

## קובץ Google Sheets מאוחד

ToraDelia משתמש בקובץ Sheets אחד עם שתי לשוניות פעילות:

- **מיפוי תמלול כתב יד** — עמודה A: `תעודת זהות`, עמודה B: `שם מלא`. זו טבלת המקור היחידה לשיוך תעודת זהות לשם ולמציאת תיקיית הסריקות.
- **קודים אישיים** — עמודות `שם`, `קוד מוסד`, `סיסמת מרכזייה`.

אין צורך בלשונית "רישום תלמידים" לצורך תמלול כתב היד. אם היא כבר קיימת בקובץ ישן, הקוד החדש אינו קורא ממנה ואינו כותב אליה.

1. פתח את פרויקט Apps Script שבו נמצא `ToraDelia_Combined_Mail_Transcription.gs`.
2. החלף את קוד הסקריפט בקובץ המעודכן שבמאגר ושמור. אין למחוק Script Properties קיימים, ובפרט את `TORADELIA_INTEGRATION_TOKEN`.
3. בחר את `setupCombinedToraDeliaSpreadsheet` ולחץ **Run**. אם כבר קיים מזהה קובץ ב-Script Properties, הפונקציה לא תיצור קובץ חדש; היא תוודא שלשונית "מיפוי תמלול כתב יד" קיימת ותכין בה את הכותרות.
4. ב-ToraDelia → ניהול → חשבון Google ודרייב, ודא שמזהה אותו קובץ מוגדר בשדה Google Sheets הראשי.
5. שתף את הקובץ עם כתובת חשבון השירות של ToraDelia בהרשאת **Editor**.
6. בלשונית "קודים אישיים" השאר את הכותרות `שם`, `קוד מוסד`, `סיסמת מרכזייה` והדבק מתחתיהן את נתוני הקודים.
7. בניהול → רישום תלמידים, הזן תעודת זהות ושם מלא ולחץ על „הוסף תלמיד”. הרשומה תישמר בלשונית „מיפוי תמלול כתב יד”, עם תעודת זהות בעמודה A ושם התיקייה המלא בעמודה B. באותו מסך ניתן להפעיל הגבלת כניסה לפי המיפוי ולשמור את הגדרות העמדה. אם הגבלת הכניסה כבויה, תלמיד יכול לשייך את שמו במסך כתב היד.

תהליך Gmail ממשיך לשמור קבצים בדרייב. אם הגרסה הישנה של הסקריפט עדיין פעילה, יש לעדכן אותה לפני שמפעילים הגבלת כניסה, כדי שמיילים לא יוכלו להוסיף רשומות ללשונית המיפוי.

הקוד אינו מוחק לשוניות או נתונים קיימים. אפשר להשאיר לשונית רישום ישנה ללא שימוש, או למחוק אותה ידנית רק לאחר שווידאת שאין בה נתונים שברצונך לשמור.

## דוח חודשי עברי

הוסיפו לפרויקט גם את `Kitvei_Daat_Monthly_Report.gs`, עדכנו את שני קובצי הסקריפט הקיימים והריצו פעם אחת את `prepareKitveiDaatMonthlyReport`. ההכנה יוצרת טופס Google מוגבל לנמעני הדוח החודשי ומתקינה את טריגר שליחת הטופס. רשימת נמעני הדוח נפרדת בתא B2 בלשונית **הגדרות דוח חודשי**; בעת העדכון הרשימה הקיימת מועתקת פעם אחת. נמעני חריגות המכסה והצהרות התשלום נשארים בלשונית **הגדרות התראות מכסה**. רשימה ריקה מפסיקה את סוג המייל המשויך לה.

לאחר עדכון שני קובצי הסקריפט והרשאות הפריסה, הריצו פעם אחת את `installKitveiDaatSeparateMailTriggers` לפני שינוי כתובות. הטריגרים `sendKitveiDaatQuotaAlerts` ו-`sendKitveiDaatMonthlyReports` יופעלו בנפרד, כל 15 דקות. לחלופין הריצו `installKitveiDaatCombinedMailTrigger` לקבלת טריגר יחיד `sendKitveiDaatAllNotifications`. המתקינים מסירים כפילויות ומונעים מלוחות הזמנים להתנגש. השאירו את `syncKitveiDaatUsageQuotas` ואת `syncKitveiDaatDriveChanges` פעילים ללא שינוי, גם אם מבטלים אחד מטריגרי השליחה. ההצהרות נרשמות מיד אך המייל נשלח בריצה המתוזמנת. לאחר הפעלה מחודשת התראות שלא נשלחו עדיין עשויות להישלח.

פרסו גרסת Web App חדשה באותה כתובת לתמיכה בספירת הכניסות מהעמדות. הדוח נשלח בכ״ט בחודש העברי, לאחר סנכרון המכסות הראשון החל מ־15:00 לפי שעון ישראל. קישור התיקון האישי תקף ל־30 יום.
