# Deploy FairwayLab to GitHub + Firebase (Phone & Multi-User Ready)

Follow these 5 steps (~5 minutes) to host FairwayLab live on Firebase Hosting, enable cloud sync across your phone & computer, and let anyone you share the link with edit and save their own clubs & distances.

---

## Step 1: Create Your Firebase Project
1. Go to [Firebase Console](https://console.firebase.google.com/) and click **Add project** (e.g. `fairwaylab-golf`).
2. In your new project, click the **Web icon (`</>`)** to register a Web App (name it `FairwayLab`), and check **"Also set up Firebase Hosting"**.
3. Copy the `firebaseConfig` object it gives you and paste it into `js/firebase-config.js` (replacing the `YOUR_...` placeholders).
4. Also put your Firebase Project ID inside `.firebaserc` (replacing `YOUR_FIREBASE_PROJECT_ID`).

## Step 2: Turn On Sign-In (Firebase Authentication)
1. In Firebase Console → **Build → Authentication → Get started**.
2. Under **Sign-in method**, enable:
   - **Google** (click Enable → select support email → Save)
   - **Email/Password** (click Enable → Save)
3. Under **Authentication → Settings → Authorized domains**, your `*.web.app` and `*.firebaseapp.com` domains are added automatically (and `localhost` works for local testing).

## Step 3: Turn On Cloud Firestore + Security Rules
1. In Firebase Console → **Build → Firestore Database → Create database** → choose a region → start in **Production mode**.
2. Click the **Rules** tab, paste the contents of `firestore.rules` from this repo, and click **Publish**.
   - This guarantees every user can **only** read/write their own private bag (`users/{uid}/...`), while optional read-only snapshot links (`sharedBags/{shareId}`) remain viewable by anyone you share them with.

## Step 4: Connect GitHub & Auto-Deploy to Firebase Hosting
1. Create a new repository on [GitHub](https://github.com/new) (e.g. `fairwaylab`).
2. In Firebase Console → **Project Settings → Service accounts → Generate new private key** (downloads a `.json` key file — never commit this file to GitHub!).
3. In your GitHub repo → **Settings → Secrets and variables → Actions**:
   - Under **Secrets**, click **New repository secret**:
     - Name: `FIREBASE_SERVICE_ACCOUNT`
     - Value: paste the entire contents of the downloaded service account `.json` file.
   - Under **Variables**, click **New repository variable**:
     - Name: `FIREBASE_PROJECT_ID`
     - Value: your Firebase Project ID (e.g. `fairwaylab-golf`).
4. Push this folder to GitHub:
   ```bash
   git add .
   git commit -m "Initial FairwayLab app with Firebase sync"
   git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
   git push -u origin main
   ```
5. Open the **Actions** tab on GitHub — within ~30 seconds your site will be live at:
   `https://<YOUR_FIREBASE_PROJECT_ID>.web.app`

---

## Step 5: Install on Your Phone (Home Screen App)
- **iPhone (Safari)**: Open your live `https://<YOUR_PROJECT_ID>.web.app` link → tap the **Share** icon → tap **Add to Home Screen**. It installs with the FairwayLab icon and opens full-screen like a native app!
- **Android (Chrome)**: Open the link → tap **⋮ → Add to Home screen / Install app**.

## How Sharing Works
- **Friends building their own bag**: Tap **⤴ Share → Copy Link** and text them the link. They can start right away (click **Blank Bag** for a clean 13-club template, or sign in with Google/Email to sync their own private bag across their devices). Their edits **never** touch your bag.
- **Sharing your yardages (read-only)**: Sign in, tap **⤴ Share → Publish / Update My Share Link**, and send them that `?share=...` link so they can view your Driving Range & Greens without editing your numbers.
