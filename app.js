// --- CONFIGURATION FIREBASE ---
const firebaseConfig = {
  apiKey: "AIzaSyDVvRxbKqlck7-V5uDZcsGqYXx7rEmMt4g",
  authDomain: "rochersaintpierre1h.firebaseapp.com",
  projectId: "rochersaintpierre1h",
  storageBucket: "rochersaintpierre1h.firebasestorage.app",
  messagingSenderId: "12413486620",
  appId: "1:12413486620:web:baede780cf1e204dc681d9"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
if (typeof db.enablePersistence === 'function') {
  db.enablePersistence({ synchronizeTabs: true }).catch(err => console.warn("Cache hors-ligne :", err.message));
}

function app() {
  return {
    tab: 'calendrier',
    syncStatus: 'synced',
    lastBookingSync: '',
    isAuthenticated: false,
    loginEmail: '',
    loginPassword: '',
    showPassword: false,
    loginError: '',

    login() {
      this.loginError = '';
      if (!this.loginEmail || !this.loginPassword) {
        this.loginError = "Veuillez remplir tous les champs.";
        return;
      }

      firebase.auth().signInWithEmailAndPassword(this.loginEmail, this.loginPassword)
        .then(() => {
          this.isAuthenticated = true;
          localStorage.setItem('hasSession', 'true');
          this.loginEmail = '';
          this.loginPassword = '';
        })
        .catch((error) => {
          console.error("Erreur de connexion :", error);
          this.loginError = "Email ou mot de passe incorrect.";
        });
    },

    logout() {
      firebase.auth().signOut().then(() => {
        localStorage.removeItem('hasSession');
        this.isAuthenticated = false;
        this.isLoaded = false;
      }).catch(err => console.error("Erreur de déconnexion :", err));
    },

    currentYear: (new Date().getMonth() >= 8) ? new Date().getFullYear() + 1 : new Date().getFullYear(),
    todayYear: new Date().getFullYear(),
    calendarMonths: [],
    gridTarifs: {},
    comptaData: {},
    showModalNew: false,
    showModalClient: false,
    showModalClientsList: false,
    selectedRes: null,
    donneesParAnnee: {},
    donnees: { 
      nomConciergerie: '', 
      pctBooking: 19, 
      pctAcompte: 30, 
      prixMenage: 75, 
      taxeSejour: 1.65, 
      prixReelMenage: 60, 
      prixRemiseCle: 60, 
      fermetures: [{debut:'', fin:''}, {debut:'', fin:''}, {debut:'', fin:''}, {debut:'', fin:''}] 
    },
    reservations: [],

    form: { nom: '', prenom: '', origine: 'booking', kitBebe: 'non', dateDebut: '', dateFin: '', nbAdulte: 1, nbEnfant: 0, telephone: '', email: '', adresse: '', codePostal: '', ville: '', pays: 'France', nbLitDouble: 0, nbLitSimple: 0, nbServiette: 0, nbTapis: 0 },
    isLoaded: false,
    saveTimeout: null,

    switchDonneesYear(yr) {
      const key = String(yr);
      if (!this.donneesParAnnee) this.donneesParAnnee = {};
      if (!this.donneesParAnnee[key]) {
        const prevKey = String(yr - 1);
        if (this.donneesParAnnee[prevKey]) {
          this.donneesParAnnee[key] = JSON.parse(JSON.stringify(this.donneesParAnnee[prevKey]));
          this.donneesParAnnee[key].fermetures = [{debut:'', fin:''}, {debut:'', fin:''}, {debut:'', fin:''}, {debut:'', fin:''}];
        } else if (this.donnees && Object.keys(this.donnees).length > 0) {
          this.donneesParAnnee[key] = JSON.parse(JSON.stringify(this.donnees));
        }
      }
      if (this.donneesParAnnee[key]) {
        this.donnees = this.donneesParAnnee[key];
      }
    },

    loadLocalBackup() {
      try {
        const raw = localStorage.getItem('rocher_app_data');
        if (raw) {
          const data = JSON.parse(raw);
          if (data.donneesParAnnee) this.donneesParAnnee = data.donneesParAnnee;
          if (data.donnees) this.donnees = data.donnees;
          if (data.gridTarifs) this.gridTarifs = data.gridTarifs;
          if (data.comptaData) this.comptaData = data.comptaData;
          if (Array.isArray(data.reservations) && data.reservations.length > 0) {
            this.reservations = data.reservations;
          }
          this.switchDonneesYear(this.currentYear);
          this.recalculateAllReservations();
          this.renderCalendar();
        }
      } catch (e) {
        console.warn("Erreur chargement backup local :", e);
      }
    },

    saveLocalBackup() {
      try {
        const state = {
          donneesParAnnee: this.donneesParAnnee,
          donnees: this.donnees,
          gridTarifs: this.gridTarifs,
          comptaData: this.comptaData,
          reservations: this.reservations || []
        };
        localStorage.setItem('rocher_app_data', JSON.stringify(state));
        localStorage.setItem('hasSession', 'true');
      } catch (e) {
        console.warn("Erreur enregistrement backup local :", e);
      }
    },

    initData() {
      this.loadLocalBackup();

      if (localStorage.getItem('hasSession') === 'true') {
        this.isAuthenticated = true;
      }

      firebase.auth().onAuthStateChanged((user) => {
        if (user) {
          localStorage.setItem('hasSession', 'true');
          this.isAuthenticated = true;
          this.loadFirebaseData();
        } else {
          if (localStorage.getItem('hasSession') !== 'true') {
            this.isAuthenticated = false;
          }
        }
      });
    },

    cleanDuplicates() {
      const seen = new Set();
      const toDeleteIds = [];

      this.reservations = this.reservations.filter(r => {
        const key = r.bookingUid 
          ? `uid_${r.bookingUid}` 
          : `${(r.nom||'').trim().toLowerCase()}_${(r.prenom||'').trim().toLowerCase()}_${r.dateDebut}_${r.dateFin}`;
        
        if (seen.has(key)) {
          toDeleteIds.push(r.id);
          return false;
        }
        seen.add(key);
        return true;
      });

      toDeleteIds.forEach(id => {
        db.collection("locations").doc("rocher1H").collection("reservations").doc(String(id)).delete().catch(() => {});
      });
    },

    loadFirebaseData() {
      db.collection("locations").doc("rocher1H").onSnapshot({ includeMetadataChanges: true }, (doc) => {
        if (doc.exists) {
          const data = doc.data();
          if (data.donneesParAnnee) this.donneesParAnnee = data.donneesParAnnee;
          if (data.donnees) this.donnees = data.donnees;
          if (data.gridTarifs) this.gridTarifs = data.gridTarifs;
          if (data.comptaData) this.comptaData = data.comptaData;
          
          this.switchDonneesYear(this.currentYear);

          if (!doc.metadata.fromCache) {
            this.isLoaded = true;
          }
          this.recalculateAllReservations();
          this.saveLocalBackup();
          this.renderCalendar();
          this.$nextTick(() => { if (window.lucide) window.lucide.createIcons(); });
        }
      }, (err) => console.warn("Erreur config Firebase :", err.message));

      db.collection("locations").doc("rocher1H").collection("reservations").onSnapshot((snapshot) => {
        const resas = [];
        snapshot.forEach((doc) => { resas.push(doc.data()); });
        this.reservations = resas;
        
        this.cleanDuplicates();
        this.saveLocalBackup();
        this.syncCustomReservationLines();
        this.recalculateAllReservations();
        this.renderCalendar();
        this.$nextTick(() => { if (window.lucide) window.lucide.createIcons(); });
      }, (err) => console.error("Erreur lecture résas :", err));
    },

    syncCustomReservationLines() {
      if (!this.isLoaded) return;
      let changed = false;

      Object.keys(this.gridTarifs).forEach(key => {
        if (key.startsWith('CUST-')) {
          const resExists = this.reservations.some(r => `CUST-${r.dateDebut}_${r.dateFin}` === key);
          if (!resExists) {
            delete this.gridTarifs[key];
            db.collection("locations").doc("rocher1H").update({ [`gridTarifs.${key}`]: firebase.firestore.FieldValue.delete() }).catch(() => {});
            changed = true;
          }
        }
      });

      this.reservations.forEach(res => {
        if (!res.dateDebut || !res.dateFin) return;
        const nuits = this.calcNights(res.dateDebut, res.dateFin);
        const [y1, m1, d1] = res.dateDebut.split('-').map(Number);
        const [y2, m2, d2] = res.dateFin.split('-').map(Number);
        
        const isStandard = (new Date(y1, m1 - 1, d1).getDay() === 6 && new Date(y2, m2 - 1, d2).getDay() === 6 && nuits % 7 === 0);
        
        if (!isStandard) {
          const key = `CUST-${res.dateDebut}_${res.dateFin}`;
          if (!this.gridTarifs[key]) {
            const defaultPublic = Math.round((400 / 7) * nuits);
            const dSettings = this.getDonneesForRes(res);
            const pct = Number(dSettings.pctBooking) || 0;
            const menage = Number(dSettings.prixMenage) || 0;
            const bookingVal = this.roundToMultiple(defaultPublic * (1 + (pct / 100)) + menage, 10);
            this.gridTarifs[key] = { 
              key, 
              label: `${res.nom} ${res.prenom}`, 
              isCustom: true, 
              public: defaultPublic, 
              booking: bookingVal, 
              correction: bookingVal, 
              libre: 0, 
              startISO: res.dateDebut, 
              endISO: res.dateFin 
            };
            changed = true;
          }
        }
      });

      if (changed) this.saveAll();
    },

    saveAll() {
      if (!this.isLoaded) return;
      this.syncStatus = 'saving';
      this.saveLocalBackup();

      clearTimeout(this.saveTimeout);
      this.saveTimeout = setTimeout(() => {
        const dataToSave = {
          donneesParAnnee: this.donneesParAnnee,
          donnees: this.donnees,
          gridTarifs: this.gridTarifs,
          comptaData: this.comptaData
        };
        const cleanData = JSON.parse(JSON.stringify(dataToSave));

        db.collection("locations").doc("rocher1H").set(cleanData, { merge: true })
          .then(() => { this.syncStatus = 'synced'; })
          .catch(e => { console.error("Erreur Firestore :", e); this.syncStatus = 'error'; });
      }, 800);
    },

    saveReservation(res) {
      if (!this.isLoaded || !res || !res.id) return;
      this.syncStatus = 'saving';
      this.saveLocalBackup();

      clearTimeout(res.saveResTimeout);
      res.saveResTimeout = setTimeout(() => {
        const cleanRes = JSON.parse(JSON.stringify(res));
        delete cleanRes.saveResTimeout; 
        
        db.collection("locations").doc("rocher1H").collection("reservations").doc(String(res.id)).set(cleanRes, { merge: true })
          .then(() => { this.syncStatus = 'synced'; })
          .catch(e => { console.error("Erreur Firestore sur la réservation :", e); this.syncStatus = 'error'; });
      }, 800);
    },

    switchTab(tabName) {
      this.tab = tabName;
      this.$nextTick(() => { if (window.lucide) window.lucide.createIcons(); });
    },

    changeGlobalYear(delta) {
      this.currentYear += delta;
      this.onYearChange();
    },

    onYearChange() {
      this.switchDonneesYear(this.currentYear);
      this.renderCalendar();
      this.syncCustomReservationLines();
      this.$nextTick(() => { if (window.lucide) window.lucide.createIcons(); });
    },

    openModalClientsList() {
      this.showModalClientsList = true;
      this.$nextTick(() => { if (window.lucide) window.lucide.createIcons(); });
    },
    
    isPerso(res) {
      if (!res) return false;
      const fullName = (res.nom + ' ' + (res.prenom || '')).toLowerCase().trim();
      const reverseName = ((res.prenom || '') + ' ' + res.nom).toLowerCase().trim();
      return fullName === 'indispo perso' || reverseName === 'indispo perso';
    },
    hasLinge(res) {
      if (!res || this.isPerso(res)) return false;
      return (Number(res.nbLitDouble) || 0) > 0 ||
             (Number(res.nbLitSimple) || 0) > 0 ||
             (Number(res.nbServiette) || 0) > 0 ||
             (Number(res.nbTapis) || 0) > 0;
    },

    get filteredLingeByYear() {
      return this.filteredReservationsByYear.filter(r => this.hasLinge(r));
    },

    get totauxLingeByYear() {
      return this.filteredLingeByYear.reduce((acc, r) => {
        acc.litDouble += Number(r.nbLitDouble) || 0;
        acc.litSimple += Number(r.nbLitSimple) || 0;
        acc.serviette += Number(r.nbServiette) || 0;
        acc.tapis += Number(r.nbTapis) || 0;
        return acc;
      }, { litDouble: 0, litSimple: 0, serviette: 0, tapis: 0 });
    },

    get nextReservation() {
      const now = new Date();
      const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      return [...this.reservations]
        .filter(r => r.dateDebut && r.dateDebut >= todayISO)
        .sort((a, b) => a.dateDebut.localeCompare(b.dateDebut))[0] || null;
    },

    isRefundable(dateStr) {
      if (!dateStr) return false;
      const [y, m, d] = dateStr.split('-').map(Number);
      const limit = new Date(y, m - 1, d);
      limit.setDate(limit.getDate() - 30);
      
      const today = new Date();
      today.setHours(0,0,0,0);
      limit.setHours(0,0,0,0);
      
      return today <= limit;
    },

    get knownClients() {
      const clients = [];
      const seen = new Set();
      const sorted = [...this.reservations].sort((a, b) => b.id - a.id);
      
      sorted.forEach(r => {
        if (!r.nom) return;
        const key = (r.nom + (r.prenom || '')).toLowerCase().trim();
        if (!seen.has(key)) {
          seen.add(key);
          clients.push(r);
        }
      });
      
      clients.sort((a, b) => a.nom.localeCompare(b.nom));
      const indispoIdx = clients.findIndex(c => {
         const fullName = (c.nom + ' ' + (c.prenom || '')).toLowerCase().trim();
         const reverseName = ((c.prenom || '') + ' ' + c.nom).toLowerCase().trim();
         return fullName === 'indispo perso' || reverseName === 'indispo perso';
      });
      if (indispoIdx > -1) {
         const indispoClient = clients.splice(indispoIdx, 1)[0];
         clients.unshift(indispoClient);
      }
      return clients;
    },

    get allClientsStats() {
      const stats = new Map();
      
      this.reservations.forEach(r => {
        if (this.isPerso(r) || !r.nom) return; 
        
        const key = (r.nom.trim() + '_' + (r.prenom || '').trim()).toLowerCase();
        
        if (!stats.has(key)) {
          stats.set(key, {
            cle: key,
            nomPrenom: r.nom.toUpperCase() + ' ' + (r.prenom || ''),
            telephone: r.telephone || '',
            email: r.email || '',
            adresseComplete: `${r.adresse || ''} ${r.codePostal || ''} ${r.ville || ''} ${r.pays || ''}`.trim() || 'N/C',
            nbSejours: 1
          });
        } else {
          const client = stats.get(key);
          client.nbSejours += 1;
          if (!client.telephone && r.telephone) client.telephone = r.telephone;
          if (!client.email && r.email) client.email = r.email;
          if (client.adresseComplete === 'N/C' && (r.adresse || r.ville)) {
              client.adresseComplete = `${r.adresse || ''} ${r.codePostal || ''} ${r.ville || ''} ${r.pays || ''}`.trim();
          }
        }
      });
      
      return Array.from(stats.values()).sort((a, b) => a.nomPrenom.localeCompare(b.nomPrenom));
    },

    loadClientIntoForm(clientId) {
      if (!clientId) return;
      
      const refRes = this.reservations.find(r => String(r.id) === String(clientId));
      if (!refRes) return;

      const nom = (refRes.nom || '').toLowerCase().trim();
      const prenom = (refRes.prenom || '').toLowerCase().trim();
      
      const pastStays = this.reservations.filter(r => 
        (r.nom || '').toLowerCase().trim() === nom && 
        (r.prenom || '').toLowerCase().trim() === prenom
      );

      pastStays.sort((a, b) => (b.dateDebut || '').localeCompare(a.dateDebut || ''));
      const c = pastStays[0];

      if (c) {
        this.form.nom = c.nom || ''; 
        this.form.prenom = c.prenom || '';
        this.form.telephone = c.telephone || ''; 
        this.form.email = c.email || '';
        this.form.adresse = c.adresse || ''; 
        this.form.codePostal = c.codePostal || '';
        this.form.ville = c.ville || ''; 
        this.form.pays = c.pays || 'France';
        
        if (c.origine) this.form.origine = c.origine;
        if (c.nbAdulte !== undefined) this.form.nbAdulte = Number(c.nbAdulte);
        if (c.nbEnfant !== undefined) this.form.nbEnfant = Number(c.nbEnfant);
        if (c.kitBebe) this.form.kitBebe = c.kitBebe;
      }
    },

    roundToMultiple(val, step = 10) { return Math.round(val / step) * step; },
    calculateBookingPrice(publicPrice) {
      if (!publicPrice) return 0;
      const pct = Number(this.donnees.pctBooking) || 0;
      const menage = Number(this.donnees.prixMenage) || 0;
      return this.roundToMultiple(publicPrice * (1 + (pct / 100)) + menage, 10);
    },

    getReservationStatus(res) {
      if (!res) return 'option';
      if (this.isPerso(res)) return 'confirme';
      if (res.codeTarif === 'booking' || res.origine === 'booking') return 'confirme';
      return ((Number(res.acompte) || 0) > 0 || (Number(res.soldePaye) || 0) > 0) ? 'confirme' : 'option';
    },

    getComptaYearData(yr) {
      const key = String(yr);
      if (!this.comptaData[key]) {
        this.comptaData[key] = { 
          menageEnPlus: 0, taxePayee: 0, taxeARetirer: 0, 
          paiementConciergerie1: 0, paiementConciergerie2: 0, paiementConciergerie3: 0, paiementConciergerie4: 0,
          rambaudT1: 0, rambaudT2: 0, rambaudT3: 0, rambaudT4: 0, rambaudReliquat: 0, 
          sorea1: 0, sorea2: 0, sorea3: 0, sorea4: 0, sorea5: 0, 
          forfait: 0, centralResa: 0, taxeFonciere: 0, taxeHabitation: 0, 
          assuranceAppart: 0, assuranceCredit: 0, internet: 251.88, 
          autreNom1: '', autreMontant1: 0, autreNom2: '', autreMontant2: 0, autreNom3: '', autreMontant3: 0, 
          impotAbattementPct: 50, impotTauxIRPct: 30, impotTauxCSGPct: 17.2 
        };
      }
      return this.comptaData[key];
    }, 

    get comptaMetrics() {
      const yr = String(this.currentYear);
      const currentD = (this.donneesParAnnee && this.donneesParAnnee[yr]) ? this.donneesParAnnee[yr] : this.donnees;
      const yearRes = this.reservations.filter(r => r.dateDebut && r.dateDebut.startsWith(yr));
      
      const totalGainBrut = yearRes.reduce((sum, r) => sum + this.calcTotalSejour(r), 0);
      
      const totalOfficiel = yearRes.filter(r => {
        const tarif = String(r.codeTarif).toLowerCase().trim();
        return tarif !== 'black' && tarif !== 'perso';
      }).reduce((sum, r) => sum + this.calcTotalSejour(r) - this.calcLingeFacture(r), 0);
      
      const taxeCalculer = yearRes.reduce((sum, r) => sum + this.calcTaxeSejour(r), 0);
      const nbNuitsTotal = yearRes.reduce((sum, r) => sum + this.calcNights(r.dateDebut, r.dateFin), 0);
      
      const nbNuitsOfficiel = yearRes.filter(r => 
        String(r.origine).toLowerCase().trim() === 'booking' || 
        String(r.codeTarif).toLowerCase().trim() === 'booking' || 
        this.calcTaxeSejour(r) > 0
      ).reduce((sum, r) => sum + this.calcNights(r.dateDebut, r.dateFin), 0);
      
      const nbSemaines = Math.round((nbNuitsTotal / 7) * 100) / 100;
      const tauxOccupation = Math.round((nbNuitsTotal / 365) * 1000) / 10;
      const paiementsRecus = yearRes.reduce((sum, r) => sum + (Number(r.acompte) || 0) + (Number(r.soldePaye) || 0), 0);
      const paiementsARecevoir = yearRes.reduce((sum, r) => sum + this.calcResteAPayer(r), 0);
      const menageEnPlus = Number(this.getComptaYearData(yr).menageEnPlus) || 0;
      const nbMenages = yearRes.filter(r => String(r.forceMenageNon).toLowerCase().trim() !== 'oui').length;
      const nbRemiseCles = yearRes.filter(r => String(r.codeTarif).toLowerCase().trim() !== 'perso' && String(r.origine).toLowerCase().trim() !== 'perso').length;
      const nbRemiseLinge = yearRes.filter(r => this.calcLingeReel(r) > 0).length;
      
      const coutTotalConciergerie = ((nbMenages + menageEnPlus) * (Number(currentD.prixReelMenage) || 60)) + (nbRemiseCles * (Number(currentD.prixRemiseCle) || 60)) + (nbRemiseLinge * (currentD.prixRemiseLinge !== undefined ? Number(currentD.prixRemiseLinge) : 10));
      const nbSejours = yearRes.length;
      const totalPersonnes = yearRes.reduce((sum, r) => sum + (Number(r.nbAdulte) || 0) + (Number(r.nbEnfant) || 0), 0);
      
      const nbBooking = yearRes.filter(r => String(r.origine).toLowerCase().trim() === 'booking').length;
      const nbValloire = yearRes.filter(r => {
         const origine = String(r.origine).toLowerCase().trim();
         return origine === 'valloire résa' || origine === 'valloire reservation';
      }).length;
      const nbRetour = yearRes.filter(r => String(r.origine).toLowerCase().trim() === 'retour').length;
      const nbPerso = yearRes.filter(r => String(r.codeTarif).toLowerCase().trim() === 'perso' || String(r.origine).toLowerCase().trim() === 'perso').length;

      const totalLingeFacture = yearRes.reduce((sum, r) => sum + this.calcLingeFacture(r), 0);
      const totalLingeReel = yearRes.reduce((sum, r) => sum + this.calcLingeReel(r), 0);
      const gainLinge = totalLingeFacture - totalLingeReel;
      
      return { 
        totalGainBrut, totalOfficiel, taxeCalculer, nbNuitsTotal, nbNuitsOfficiel, nbSemaines, tauxOccupation, paiementsRecus, paiementsARecevoir, nbMenages, menageEnPlus, totalMenagesConciergerie: nbMenages + menageEnPlus, nbRemiseCles, nbRemiseLinge, nbPerso: nbPerso, coutTotalConciergerie, nbSejours, nbMoyenPersonnes: nbSejours > 0 ? (totalPersonnes / nbSejours).toFixed(2) : 0, nbOrigineBooking: nbBooking, nbOrigineValloire: nbValloire, nbOrigineRetour: nbRetour, nbOriginePerso: nbPerso, pctOrigineBooking: nbSejours > 0 ? Math.round((nbBooking / nbSejours) * 100) : 0, pctOrigineValloire: nbSejours > 0 ? Math.round((nbValloire / nbSejours) * 100) : 0, pctOrigineRetour: nbSejours > 0 ? Math.round((nbRetour / nbSejours) * 100) : 0, pctOriginePerso: nbSejours > 0 ? Math.round((nbPerso / nbSejours) * 100) : 0, totalLingeFacture, totalLingeReel, gainLinge
      };
    },

    get comptaTotalRambaud() { const d = this.getComptaYearData(this.currentYear); return (Number(d.rambaudT1)||0) + (Number(d.rambaudT2)||0) + (Number(d.rambaudT3)||0) + (Number(d.rambaudT4)||0) + (Number(d.rambaudReliquat)||0); },
    get comptaTotalSorea() { const d = this.getComptaYearData(this.currentYear); return (Number(d.sorea1)||0) + (Number(d.sorea2)||0) + (Number(d.sorea3)||0) + (Number(d.sorea4)||0) + (Number(d.sorea5)||0); },
    get comptaTotalTaxesDirectes() { const d = this.getComptaYearData(this.currentYear); return (Number(d.taxeFonciere)||0) + (Number(d.taxeHabitation)||0); },
    get comptaTotalAutres() { const d = this.getComptaYearData(this.currentYear); return (Number(d.autreMontant1)||0) + (Number(d.autreMontant2)||0) + (Number(d.autreMontant3)||0); },

    get comptaCalculImpots() {
      const d = this.getComptaYearData(this.currentYear);
      const baseBrute = Math.max(0, this.comptaMetrics.totalOfficiel - this.comptaMetrics.taxeCalculer);
      const partImposablePct = Math.max(0, 100 - (Number(d.impotAbattementPct) || 0));
      const imposable = baseBrute * (partImposablePct / 100);
      const ir = imposable * ((Number(d.impotTauxIRPct) || 0) / 100);
      const csg = imposable * ((Number(d.impotTauxCSGPct) || 0) / 100);
      return { montantImposable: imposable, montantIR: ir, montantCSG: csg, totalImpots: ir + csg };
    },

    get comptaTotalGeneralCharges() {
      const d = this.getComptaYearData(this.currentYear);
      return this.comptaMetrics.taxeCalculer + this.comptaMetrics.coutTotalConciergerie + (Number(d.assuranceAppart)||0) + (Number(d.assuranceCredit)||0) + this.comptaTotalRambaud + this.comptaTotalSorea + this.comptaTotalTaxesDirectes + (Number(d.forfait)||0) + (Number(d.centralResa)||0) + (Number(d.internet)||0) + this.comptaTotalAutres + this.comptaCalculImpots.totalImpots + this.comptaMetrics.totalLingeReel;
    },

   get comptaTaxeRestante() {
      const yearObj = this.getComptaYearData(this.currentYear);
      const taxePayeeTotale = (Number(yearObj.taxePayee) || 0) + 
                              (Number(yearObj.taxePayeeT1) || 0) + 
                              (Number(yearObj.taxePayeeT2) || 0) + 
                              (Number(yearObj.taxePayeeT3) || 0) + 
                              (Number(yearObj.taxePayeeT4) || 0);
      return Math.max(0, this.comptaMetrics.taxeCalculer - taxePayeeTotale - (Number(yearObj.taxeARetirer) || 0));
    },
    
    get comptaRestantTotal() { return this.comptaMetrics.totalGainBrut - this.comptaTotalGeneralCharges; },
    get comptaPourcentageRatio() { return this.comptaTotalGeneralCharges === 0 ? 0 : (this.comptaMetrics.totalGainBrut / this.comptaTotalGeneralCharges) * 100; },
    get comptaCreditAnnuel() { return 5551.20; },
    get comptaCreditReste() { return this.comptaCreditAnnuel - this.comptaRestantTotal; },
    get comptaCreditFinancePourcentage() { return 100 - ((this.comptaCreditReste / this.comptaCreditAnnuel) * 100); },
    get comptaCreditRestePersMois() { return this.comptaCreditReste / 24; },

    isDateClosed(dateStr) {
      if (!dateStr) return false;
      const yr = dateStr.split('-')[0];
      const dSettings = (this.donneesParAnnee && this.donneesParAnnee[yr]) ? this.donneesParAnnee[yr] : this.donnees;
      if (!dSettings || !dSettings.fermetures) return false;
      return dSettings.fermetures.some(f => f.debut && f.fin && dateStr >= f.debut && dateStr <= f.fin);
    },

    getColorForRes(res, isClosed) {
      if (isClosed) return '#e2e8f0'; 
      if (!res) return 'rgba(52, 211, 153, 0.3)'; 
      if (this.isPerso(res)) return 'rgba(96, 165, 250, 0.4)'; 
      if (this.getReservationStatus(res) === 'option') return 'rgba(251, 191, 36, 0.4)'; 
      return 'rgba(248, 113, 113, 0.4)'; 
    },

    getDayTooltip(day) {
      if (day.isClosed) return 'Fermé';
      if (!day.resMatin && !day.resAprem) return 'Libre';
      
      if (day.resMatin && day.resAprem && day.resMatin.id === day.resAprem.id) {
        const res = day.resMatin;
        return (this.isPerso(res) ? 'Perso : ' : (this.getReservationStatus(res) === 'confirme' ? 'Confirmé : ' : 'Option : ')) + res.nom + ' ' + (res.prenom || '');
      }
      
      let tMatin = day.resMatin ? (this.isPerso(day.resMatin) ? 'Perso' : day.resMatin.nom) : 'Libre';
      let tAprem = day.resAprem ? (this.isPerso(day.resAprem) ? 'Perso' : day.resAprem.nom) : 'Libre';
      return `Matin (Départ) : ${tMatin} \nAprem (Arrivée) : ${tAprem}`;
    },

    renderCalendar() {
      const months = [];
      for (let m = 0; m < 12; m++) {
        const date = new Date(this.currentYear, m, 1);
        let firstDayIndex = date.getDay() - 1;
        if (firstDayIndex === -1) firstDayIndex = 6;
        const daysArr = [];
        for (let d = 1; d <= new Date(this.currentYear, m + 1, 0).getDate(); d++) {
          const currentDayStr = `${this.currentYear}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          
          const resMatin = this.reservations.find(r => currentDayStr > r.dateDebut && currentDayStr <= r.dateFin);
          const resAprem = this.reservations.find(r => currentDayStr >= r.dateDebut && currentDayStr < r.dateFin);
          
          const isClosed = this.isDateClosed(currentDayStr);
          
          daysArr.push({ dayNum: d, dateStr: currentDayStr, resMatin: resMatin || null, resAprem: resAprem || null, isClosed: isClosed });
        }
        months.push({ name: date.toLocaleString('fr-FR', { month: 'long' }), padding: firstDayIndex, days: daysArr });
      }
      this.calendarMonths = months;

      let d = new Date(this.currentYear, 0, 1);
      while (d.getDay() !== 6) { d.setDate(d.getDate() + 1); }
      let wNum = 1;
      while (d.getFullYear() <= this.currentYear && wNum <= 52) {
        const start = new Date(d); const end = new Date(d); end.setDate(end.getDate() + 7);
        const key = `STD-${this.currentYear}-W${String(wNum).padStart(2, '0')}`;
        const startISO = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
        const endISO = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
        if (!this.gridTarifs[key]) {
          const bookingVal = this.calculateBookingPrice(400);
          this.gridTarifs[key] = { key, label: 'Semaine ' + wNum, isCustom: false, public: 400, booking: bookingVal, correction: bookingVal, libre: 0, startISO, endISO };
        } else {
          this.gridTarifs[key].startISO = startISO; this.gridTarifs[key].endISO = endISO;
          if (this.gridTarifs[key].correction === undefined) this.gridTarifs[key].correction = this.gridTarifs[key].booking;
        }
        d.setDate(d.getDate() + 7); wNum++;
      }
    },

    get filteredGridTarifs() {
      const currentYearRows = Object.values(this.gridTarifs).filter(r => r.startISO && r.startISO.startsWith(String(this.currentYear)));
      const customLines = currentYearRows.filter(r => r.isCustom);
      return currentYearRows.filter(row => {
        if (row.isCustom) return true;
        const isCovered = customLines.some(cust => (row.startISO < cust.endISO && row.endISO > cust.startISO));
        return !isCovered;
      }).sort((a, b) => a.startISO.localeCompare(b.startISO));
    },
get filteredReservationsByYear() {
      return this.reservations.filter(r => r.dateDebut && r.dateDebut.startsWith(String(this.currentYear))).sort((a, b) => a.dateDebut.localeCompare(b.dateDebut));
    },

    get filteredPaiementsByYear() {
      return this.filteredReservationsByYear.filter(r => !this.isPerso(r));
    },

    getTarifRowForStay(dateDebut, dateFin) {
      const customKey = `CUST-${dateDebut}_${dateFin}`;
      if (this.gridTarifs[customKey]) return this.gridTarifs[customKey];
      const rows = Object.values(this.gridTarifs);
      for (let r of rows) if (r.startISO === dateDebut && r.endISO === dateFin) return r;
      for (let r of rows) if (dateDebut >= r.startISO && dateDebut < r.endISO) return r;
      return { public: 400, booking: 550, correction: 550, libre: 0 };
    },

   getReservationForTarif(w) {
      if (w.isCustom) {
        return this.reservations.find(r => w.key === `CUST-${r.dateDebut}_${r.dateFin}`) || null;
      }
      return this.reservations.find(r => r.dateDebut && r.dateFin && w.startISO >= r.dateDebut && w.endISO <= r.dateFin);
    },

    calculateStayPrice(dateDebut, dateFin, codeTarif) {
      if (!dateDebut || !dateFin) return 0;
      const row = this.getTarifRowForStay(dateDebut, dateFin);
      if (codeTarif === 'booking') return Number(row.correction) || Number(row.booking) || 0;
      if (['libre', 'perso', 'black'].includes(codeTarif)) return Number(row.libre) || 0;
      return Number(row.public) || 0;
    },
getDonneesForRes(res) {
      if (!res || !res.dateDebut) return this.donnees;
      const yr = res.dateDebut.split('-')[0];
      return (this.donneesParAnnee && this.donneesParAnnee[yr]) ? this.donneesParAnnee[yr] : this.donnees;
    },

    calcLingeFacture(res) {
      if (!res || this.isPerso(res)) return 0;
      const dSettings = this.getDonneesForRes(res);
      const p = dSettings.prixLinge || { litDoubleFacture: 20, litSimpleFacture: 18, servietteFacture: 8, tapisFacture: 8 };
      return (Number(res.nbLitDouble) || 0) * (Number(p.litDoubleFacture) || 0) +
             (Number(res.nbLitSimple) || 0) * (Number(p.litSimpleFacture) || 0) +
             (Number(res.nbServiette) || 0) * (Number(p.servietteFacture) || 0) +
             (Number(res.nbTapis) || 0) * (Number(p.tapisFacture) || 0);
    },

    calcLingeReel(res) {
      if (!res || this.isPerso(res)) return 0;
      const dSettings = this.getDonneesForRes(res);
      const p = dSettings.prixLinge || { litDoubleReel: 19, litSimpleReel: 16, servietteReel: 6, tapisReel: 5 };
      return (Number(res.nbLitDouble) || 0) * (Number(p.litDoubleReel) || 0) +
             (Number(res.nbLitSimple) || 0) * (Number(p.litSimpleReel) || 0) +
             (Number(res.nbServiette) || 0) * (Number(p.servietteReel) || 0) +
             (Number(res.nbTapis) || 0) * (Number(p.tapisReel) || 0);
    },
    
    calcMenage(res) {
      const dSettings = this.getDonneesForRes(res);
      return (!res || res.forceMenageNon === 'oui' || res.codeTarif === 'perso') ? 0 : (['public', 'libre', 'black'].includes(res.codeTarif || 'public') ? (Number(dSettings.prixMenage) || 0) : 0);
    },
    
calcTaxeSejour(res) {
      if (!res || !res.dateDebut || ['perso', 'black', 'booking'].includes(res.codeTarif || 'public')) return 0;
      const yr = res.dateDebut.split('-')[0];
      let rate = Number(this.donnees.taxeSejour) || 0;
      if (this.donneesParAnnee && this.donneesParAnnee[yr] && this.donneesParAnnee[yr].taxeSejour !== undefined) {
        rate = Number(this.donneesParAnnee[yr].taxeSejour);
      }
      return this.calcNights(res.dateDebut, res.dateFin) * (Number(res.nbAdulte) || 0) * rate;
    },

    calcTotalSejour(res) { return !res ? 0 : (Number(res.prixTotal) || 0) + this.calcMenage(res) + this.calcTaxeSejour(res) + this.calcLingeFacture(res); },
    
   calcAcompte(res) {
      if (!res) return 0;
      const dSettings = this.getDonneesForRes(res);
      const pct = (Number(dSettings.pctAcompte) || 30) / 100;
      return Math.ceil((Number(res.prixTotal) || 0) * pct);
    },
    
    calcResteAPayer(res) { return !res ? 0 : Math.max(0, this.calcTotalSejour(res) - (Number(res.acompte) || 0) - (Number(res.soldePaye) || 0)); },

    recalculateAllReservations() { this.reservations.forEach(r => { if (!r.codeTarif) r.codeTarif = 'public'; r.prixTotal = this.calculateStayPrice(r.dateDebut, r.dateFin, r.codeTarif); }); },

   openModalNewRes() { this.form = { nom: '', prenom: '', origine: 'booking', kitBebe: 'non', dateDebut: '', dateFin: '', nbAdulte: 1, nbEnfant: 0, telephone: '', email: '', adresse: '', codePostal: '', ville: '', pays: 'France', nbLitDouble: 0, nbLitSimple: 0, nbServiette: 0, nbTapis: 0 }; this.showModalNew = true; },
    
    onStartDateChange() { if (this.form.dateFin && this.form.dateFin < this.form.dateDebut) this.form.dateFin = this.form.dateDebut; },

    submitReservation() {
      if (this.form.dateFin <= this.form.dateDebut) return alert("La date de départ doit être après l'arrivée.");
      const yr = this.form.dateDebut.split('-')[0];
      const dSettings = (this.donneesParAnnee && this.donneesParAnnee[yr]) ? this.donneesParAnnee[yr] : this.donnees;

      if (dSettings && Array.isArray(dSettings.fermetures)) {
        const estFerme = dSettings.fermetures.some(f => f.debut && f.fin && (this.form.dateDebut < f.fin) && (this.form.dateFin > f.debut));
        if (estFerme && !confirm("Le logement est FERMÉ sur cette période !\nVoulez-vous forcer la création de cette réservation ?")) return;
      }

      const chevauchement = this.reservations.some(r => (this.form.dateDebut < r.dateFin) && (this.form.dateFin > r.dateDebut));
      if (chevauchement && !confirm("Ces dates chevauchent une réservation déjà existante !\nVoulez-vous forcer la création ?")) return;

      if (this.isPerso(this.form)) {
        this.form.nbLitDouble = 0;
        this.form.nbLitSimple = 0;
        this.form.nbServiette = 0;
        this.form.nbTapis = 0;
      }
      const tarifDefaut = this.form.origine === 'booking' ? 'booking' : 'public';

      const newRes = { 
        id: Date.now(), 
        codeTarif: tarifDefaut, 
        acompte: 0, soldePaye: 0, 
        dateVirementAcompte: '', numVirementAcompte: '', 
        dateVirementSolde: '', numVirementSolde: '', 
        cautionRecue: 'non', cautionRendue: 'non', 
        forceMenageNon: 'non', 
        ...this.form 
      };
      newRes.prixTotal = this.calculateStayPrice(newRes.dateDebut, newRes.dateFin, newRes.codeTarif);
      
      this.reservations.push(newRes);
      this.saveLocalBackup();

      db.collection("locations").doc("rocher1H").collection("reservations").doc(String(newRes.id)).set(newRes);
      
      this.syncCustomReservationLines();
      this.saveAll(); 
      this.renderCalendar();
      this.showModalNew = false; 
    },

    openClientCard(res) { this.selectedRes = res; this.showModalClient = true; this.$nextTick(() => { if (window.lucide) window.lucide.createIcons(); }); },

    calcNights(start, end) { return (!start || !end) ? 0 : Math.max(0, Math.round((new Date(end.split('-')[0], end.split('-')[1] - 1, end.split('-')[2]) - new Date(start.split('-')[0], start.split('-')[1] - 1, start.split('-')[2])) / (1000 * 60 * 60 * 24))); },
    formatDate(dStr) { return !dStr ? '' : `${dStr.split('-')[2]}/${dStr.split('-')[1]}`; },
   formatCurrency(val) {
      return (Number(val) || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
    },
  }
}