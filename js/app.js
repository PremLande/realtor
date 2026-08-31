/**
 * Main Application Logic & UX Controller with JWT Auth & Video Support
 */
document.addEventListener('DOMContentLoaded', async () => {
  // Initialize Database
  await window.propertyDB.init();
  await window.propertyDB.seedInitialDataIfEmpty();

  // Application State
  let properties = [];
  let map = null;
  let markersGroup = null;
  let activeEditingId = null;
  let currentImageBase64 = null;
  let currentVideoBase64 = null;
  let activeGeoCoordinates = { lat: 37.7749, lng: -122.4194, address: '' };

  // Auth State
  let currentUser = JSON.parse(localStorage.getItem('auth_user') || 'null');
  let currentRole = currentUser ? currentUser.role : 'user';

  // DOM Element References
  const mapContainer = document.getElementById('leaflet-map');
  const propertyGrid = document.getElementById('properties-grid');
  const modalBackdrop = document.getElementById('property-modal');
  const modalTitle = document.getElementById('modal-title-text');
  const modalCloseBtn = document.getElementById('modal-close-btn');
  const cancelModalBtn = document.getElementById('cancel-modal-btn');
  const propertyForm = document.getElementById('property-form');
  
  // Auth DOM Elements
  const headerUserDisplay = document.getElementById('header-user-display');
  const headerRoleBadge = document.getElementById('header-role-badge');
  const authActionBtn = document.getElementById('auth-action-btn');
  const authModal = document.getElementById('auth-modal');
  const authModalTitle = document.getElementById('auth-modal-title');
  const authModalCloseBtn = document.getElementById('auth-modal-close-btn');
  const authForm = document.getElementById('auth-form');
  const authUsernameInput = document.getElementById('auth-username');
  const authPasswordInput = document.getElementById('auth-password');
  const authRoleSelectGroup = document.getElementById('auth-role-select-group');
  const authRoleSelect = document.getElementById('auth-role');
  const authSubmitBtn = document.getElementById('auth-submit-btn');
  const authErrorMsg = document.getElementById('auth-error-msg');
  const authToggleLink = document.getElementById('auth-toggle-link');
  const authTogglePrompt = document.getElementById('auth-toggle-prompt');

  // Camera, Video & Geo Elements
  const videoFeed = document.getElementById('camera-feed');
  const shutterBtn = document.getElementById('shutter-btn');
  const retakeBtn = document.getElementById('retake-btn');
  const fileUploadInput = document.getElementById('file-upload-input');
  const videoUploadInput = document.getElementById('video-upload-input');
  const videoPreviewWrapper = document.getElementById('video-preview-wrapper');
  const uploadedVideoPreview = document.getElementById('uploaded-video-preview');
  const removeVideoBtn = document.getElementById('remove-video-btn');
  const previewImg = document.getElementById('captured-preview');
  const geoAddressText = document.getElementById('geo-address-display');
  const geoCoordsText = document.getElementById('geo-coords-display');
  const refreshGeoBtn = document.getElementById('refresh-geo-btn');
  const themeToggleBtn = document.getElementById('theme-toggle');

  // Stats Counters
  const totalPropsCount = document.getElementById('stat-total-props');
  const totalValueText = document.getElementById('stat-total-value');
  const forSaleCount = document.getElementById('stat-sale-props');
  const forRentCount = document.getElementById('stat-rent-props');

  // Nav View Triggers
  const navButtons = document.querySelectorAll('[data-view]');
  const viewSections = document.querySelectorAll('.view-section');

  // --- Auth UI Controller ---
  let isRegisterMode = false;

  function updateAuthHeaderUI() {
    if (currentUser) {
      headerUserDisplay.textContent = currentUser.username;
      headerRoleBadge.textContent = currentUser.role.toUpperCase();
      headerRoleBadge.style.background = currentUser.role === 'admin' ? 'rgba(239, 68, 68, 0.2)' : 'rgba(99, 102, 241, 0.2)';
      headerRoleBadge.style.color = currentUser.role === 'admin' ? '#ef4444' : 'var(--accent-primary)';
      authActionBtn.innerHTML = '<i class="ri-logout-box-line"></i> <span>Logout</span>';
      authActionBtn.className = 'btn-secondary';
    } else {
      headerUserDisplay.textContent = 'Guest';
      headerRoleBadge.textContent = 'USER';
      headerRoleBadge.style.background = 'rgba(148, 163, 184, 0.2)';
      headerRoleBadge.style.color = 'var(--text-muted)';
      authActionBtn.innerHTML = '<i class="ri-login-box-line"></i> <span>Login</span>';
      authActionBtn.className = 'btn-primary';
    }
  }

  updateAuthHeaderUI();

  authActionBtn.addEventListener('click', (e) => {
    e.preventDefault();
    if (currentUser) {
      // Logout
      localStorage.removeItem('auth_token');
      localStorage.removeItem('auth_user');
      currentUser = null;
      currentRole = 'user';
      updateAuthHeaderUI();
      refreshData();
    } else {
      openAuthModal();
    }
  });

  function openAuthModal() {
    isRegisterMode = false;
    authForm.reset();
    authErrorMsg.style.display = 'none';
    authModalTitle.textContent = 'Sign In to GeoEstate';
    authSubmitBtn.textContent = 'Sign In';
    authTogglePrompt.textContent = "Don't have an account?";
    authToggleLink.textContent = 'Register';
    authRoleSelectGroup.style.display = 'none';
    authModal.classList.add('active');
  }

  function closeAuthModal() {
    authModal.classList.remove('active');
  }

  authModalCloseBtn.addEventListener('click', closeAuthModal);

  authToggleLink.addEventListener('click', (e) => {
    e.preventDefault();
    isRegisterMode = !isRegisterMode;
    authErrorMsg.style.display = 'none';
    if (isRegisterMode) {
      authModalTitle.textContent = 'Register New Account';
      authSubmitBtn.textContent = 'Create Account';
      authTogglePrompt.textContent = 'Already have an account?';
      authToggleLink.textContent = 'Sign In';
      authRoleSelectGroup.style.display = 'block';
    } else {
      authModalTitle.textContent = 'Sign In to GeoEstate';
      authSubmitBtn.textContent = 'Sign In';
      authTogglePrompt.textContent = "Don't have an account?";
      authToggleLink.textContent = 'Register';
      authRoleSelectGroup.style.display = 'none';
    }
  });

  // Quick Demo Login Fill Buttons
  const quickUserBtn = document.getElementById('quick-fill-user');
  const quickAdminBtn = document.getElementById('quick-fill-admin');

  if (quickUserBtn) {
    quickUserBtn.addEventListener('click', () => {
      authUsernameInput.value = 'user';
      authPasswordInput.value = 'user123';
      authForm.requestSubmit();
    });
  }

  if (quickAdminBtn) {
    quickAdminBtn.addEventListener('click', () => {
      authUsernameInput.value = 'admin';
      authPasswordInput.value = 'admin123';
      authForm.requestSubmit();
    });
  }

  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authErrorMsg.style.display = 'none';

    const username = authUsernameInput.value.trim();
    const password = authPasswordInput.value.trim();
    const role = authRoleSelect.value;

    const endpoint = isRegisterMode ? '/api/auth/register' : '/api/auth/login';
    const payload = isRegisterMode ? { username, password, role } : { username, password };

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const text = await res.text();
      let data;
      try {
        data = text ? JSON.parse(text) : {};
      } catch (e) {
        throw new Error(`Server response error (${res.status}): ${text || 'Empty response'}`);
      }

      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed');
      }

      localStorage.setItem('auth_token', data.token);
      localStorage.setItem('auth_user', JSON.stringify(data.user));
      currentUser = data.user;
      currentRole = data.user.role;

      updateAuthHeaderUI();
      closeAuthModal();
      await refreshData();
    } catch (err) {
      authErrorMsg.textContent = err.message;
      authErrorMsg.style.display = 'block';
    }
  });

  // --- Theme Toggle Engine ---
  let isDarkMode = true;
  themeToggleBtn.addEventListener('click', () => {
    isDarkMode = !isDarkMode;
    document.documentElement.setAttribute('data-theme', isDarkMode ? 'dark' : 'light');
    themeToggleBtn.querySelector('i').className = isDarkMode ? 'ri-sun-line' : 'ri-moon-line';
  });

  // --- View Switcher ---
  const handleNavClick = (btn, e) => {
    if (e) e.preventDefault();
    const targetView = btn.getAttribute('data-view');

    if (targetView === 'camera-log') {
      openPropertyModal(null);
      return;
    }

    navButtons.forEach(b => b.classList.remove('active'));
    document.querySelectorAll(`[data-view="${targetView}"]`).forEach(b => b.classList.add('active'));

    viewSections.forEach(sec => sec.classList.remove('active-view'));
    const activeSection = document.getElementById(`${targetView}-view`);
    if (activeSection) {
      activeSection.classList.add('active-view');
    }

    if (targetView === 'map' && map) {
      setTimeout(() => map.invalidateSize(), 200);
    }
  };

  navButtons.forEach(btn => {
    btn.addEventListener('click', (e) => handleNavClick(btn, e));
    btn.addEventListener('touchend', (e) => {
      e.preventDefault();
      handleNavClick(btn, null);
    });
  });

  // --- Initialize Leaflet Map ---
  function initMap() {
    if (map) return;

    map = L.map(mapContainer, { zoomControl: false }).setView([37.7749, -122.4194], 12);
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const googleApiKey = 'AIzaSyDZvQz6ksKTJGOU1yshuD6fCe-HDFW09HM';
    L.tileLayer(`https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=${googleApiKey}`, {
      attribution: '&copy; Google Maps',
      maxZoom: 20
    }).addTo(map);

    markersGroup = L.layerGroup().addTo(map);
  }

  // --- Refresh Properties & Render Views ---
  async function refreshData() {
    properties = await window.propertyDB.getAllProperties();
    renderPropertyList(properties);
    renderMapMarkers(properties);
    updateStats(properties);
  }

  // Dynamic field toggle for Plot vs Villa/Flat and Broker Name
  const propTypeSelect = document.getElementById('prop-type');
  const propReferredSelect = document.getElementById('prop-referred');
  const residentialFields = document.getElementById('residential-fields');
  const brokerNameGroup = document.getElementById('broker-name-group');

  const sqftInput = document.getElementById('prop-sqft');
  const rateSqftInput = document.getElementById('prop-rate-sqft');
  const priceInput = document.getElementById('prop-price');

  function autoCalculateTotalPrice() {
    if (!sqftInput || !rateSqftInput || !priceInput) return;
    const sqft = Number(sqftInput.value || 0);
    const rate = Number(rateSqftInput.value || 0);
    if (sqft > 0 && rate > 0) {
      priceInput.value = Math.round(sqft * rate);
    }
  }

  if (sqftInput) sqftInput.addEventListener('input', autoCalculateTotalPrice);
  if (rateSqftInput) rateSqftInput.addEventListener('input', autoCalculateTotalPrice);

  function toggleResidentialFields() {
    if (!propTypeSelect || !residentialFields) return;
    const selectedType = propTypeSelect.value.toLowerCase();
    if (selectedType.includes('plot') || selectedType.includes('land')) {
      residentialFields.style.display = 'none';
    } else {
      residentialFields.style.display = 'grid';
    }
  }

  function toggleBrokerNameField() {
    if (!propReferredSelect || !brokerNameGroup) return;
    const val = propReferredSelect.value;
    if (val === 'Agent / Broker') {
      brokerNameGroup.style.display = 'block';
    } else {
      brokerNameGroup.style.display = 'none';
    }
  }

  if (propTypeSelect) {
    propTypeSelect.addEventListener('change', toggleResidentialFields);
  }

  if (propReferredSelect) {
    propReferredSelect.addEventListener('change', toggleBrokerNameField);
  }

  // Render List View
  function renderPropertyList(props) {
    propertyGrid.innerHTML = '';

    if (props.length === 0) {
      propertyGrid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 4rem 1rem; color: var(--text-muted);">
          <i class="ri-camera-lens-line" style="font-size: 3rem; margin-bottom: 1rem; display: inline-block;"></i>
          <h3>No properties logged yet</h3>
          <p style="font-size: 0.9rem; margin-top: 0.5rem;">Tap "Log Property" to capture a new property via Camera & GPS.</p>
        </div>
      `;
      return;
    }

    props.forEach(prop => {
      const card = document.createElement('div');
      card.className = 'property-card';
      
      const isOwner = currentUser && prop.createdBy === currentUser.username;
      const isAdmin = currentRole === 'admin';
      const isBrokerOwner = currentRole === 'broker' && isOwner;

      const deleteBtnHtml = isAdmin 
        ? `<button class="card-btn delete-btn" data-id="${prop.id}" title="Delete Property (Admin Only)"><i class="ri-delete-bin-line"></i></button>`
        : (isBrokerOwner 
            ? `<button class="card-btn delist-btn" data-id="${prop.id}" title="Delist Property (Set Status to Sold Out)" style="background: rgba(239, 68, 68, 0.2); color: #ef4444; border-color: rgba(239, 68, 68, 0.4);"><i class="ri-eye-off-line"></i></button>`
            : `<button class="card-btn delete-btn disabled-btn" data-id="${prop.id}" title="Restricted" style="opacity: 0.4; cursor: not-allowed;"><i class="ri-lock-line"></i></button>`);

      const videoBadge = prop.video ? `<span style="position: absolute; bottom: 8px; left: 8px; background: rgba(0,0,0,0.7); color: #fff; padding: 2px 8px; border-radius: 12px; font-size: 0.75rem; display: flex; align-items: center; gap: 4px;"><i class="ri-video-line"></i> Video</span>` : '';

      const privacyBadge = prop.visibility === 'private'
        ? `<span style="position: absolute; top: 8px; left: 8px; background: rgba(239, 68, 68, 0.85); color: #fff; padding: 2px 8px; border-radius: 12px; font-size: 0.7rem; font-weight: 700; display: flex; align-items: center; gap: 3px;"><i class="ri-lock-fill"></i> PRIVATE</span>`
        : '';

      const isPlot = prop.type === 'Plot' || prop.type === 'Land';
      const specsHtml = isPlot
        ? `<span class="spec-item"><i class="ri-ruler-line"></i> ${prop.areaSqFt || 0} sqft</span>
           <span class="spec-item"><i class="ri-landscape-line"></i> Plot / Land</span>`
        : `<span class="spec-item"><i class="ri-hotel-bed-line"></i> ${prop.bedrooms || 0} BHK</span>
           <span class="spec-item"><i class="ri-drop-line"></i> ${prop.bathrooms || 0} Baths</span>
           <span class="spec-item"><i class="ri-restaurant-line"></i> ${prop.kitchens || 0} Kitchen</span>
           <span class="spec-item"><i class="ri-ruler-line"></i> ${prop.areaSqFt || 0} sqft</span>`;

      const formattedPrice = prop.status === 'rent' ? `₹${Number(prop.price).toLocaleString('en-IN')}/mo` : `₹${Number(prop.price).toLocaleString('en-IN')}`;
      const statusBadgeText = prop.status === 'sale' ? 'FOR SALE' : (prop.status === 'rent' ? 'FOR RENT' : 'SOLD OUT');

      card.innerHTML = `
        <div class="card-img-wrapper">
          <img src="${prop.image || './assets/villa.jpg'}" alt="${prop.title}" class="card-img" />
          <span class="tag-badge ${prop.status}">${statusBadgeText}</span>
          ${privacyBadge}
          ${videoBadge}
          <div class="card-actions-overlay">
            <button class="card-btn edit-btn" data-id="${prop.id}" title="Edit Property"><i class="ri-edit-line"></i></button>
            ${deleteBtnHtml}
          </div>
        </div>
        <div class="card-body">
          <div>
            <div class="card-price">${formattedPrice}</div>
            <div class="card-title">${prop.title}</div>
            <div class="card-address"><i class="ri-map-pin-line"></i> ${prop.address || 'Geo Coordinates Tagged'}</div>
            ${prop.referredBy && prop.referredBy !== 'Direct / None' ? `<div style="font-size: 0.75rem; color: var(--accent-primary); margin-top: 4px;"><i class="ri-user-shared-line"></i> Ref: ${prop.referredBy}</div>` : ''}
          </div>
          <div class="card-specs" style="margin-top: 0.5rem;">
            ${specsHtml}
          </div>
        </div>
      `;

      // Card edit action
      card.querySelector('.edit-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openPropertyModal(prop.id);
      });

      // Card delist action (Broker)
      const delistBtn = card.querySelector('.delist-btn');
      if (delistBtn) {
        delistBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (confirm(`Do you want to delist "${prop.title}" and mark it as Sold Out?`)) {
            try {
              prop.status = 'sold';
              await window.propertyDB.saveProperty(prop);
              refreshData();
            } catch (err) {
              alert('Delist failed: ' + err.message);
            }
          }
        });
      }

      // Card delete action (Admin)
      const deleteBtn = card.querySelector('.delete-btn:not(.disabled-btn)');
      if (deleteBtn) {
        deleteBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (confirm(`Are you sure you want to delete "${prop.title}" permanently?`)) {
            try {
              await window.propertyDB.deleteProperty(prop.id);
              refreshData();
            } catch (err) {
              alert('Delete failed: ' + err.message);
            }
          }
        });
      }

      // Card click -> show map marker
      card.addEventListener('click', () => {
        if (prop.lat && prop.lng) {
          document.querySelector('[data-view="map"]').click();
          map.setView([prop.lat, prop.lng], 16);
        }
      });

      propertyGrid.appendChild(card);
    });
  }

  // Render Map Markers
  function renderMapMarkers(props) {
    if (!map || !markersGroup) return;
    markersGroup.clearLayers();

    const bounds = L.latLngBounds();

    props.forEach(prop => {
      if (prop.lat && prop.lng) {
        const displayPrice = prop.price >= 10000000 
          ? `₹${(prop.price / 10000000).toFixed(2)}Cr` 
          : (prop.price >= 100000 ? `₹${(prop.price / 100000).toFixed(1)}Lakh` : `₹${Number(prop.price).toLocaleString('en-IN')}`);

        const pinColor = prop.status === 'sale' ? '#6366f1' : (prop.status === 'rent' ? '#10b981' : '#ef4444');

        const marker = L.marker([prop.lat, prop.lng], {
          icon: L.divIcon({
            className: 'custom-map-pin',
            html: `<div style="
              background: ${pinColor};
              color: white; padding: 4px 8px; border-radius: 12px; font-weight: bold; font-size: 12px;
              box-shadow: 0 4px 10px rgba(0,0,0,0.3); border: 2px solid white; display: flex; align-items: center; gap: 4px;">
              <i class="ri-building-line"></i> ${displayPrice}
            </div>`,
            iconSize: [85, 30],
            iconAnchor: [42, 15]
          })
        });

        const videoElem = prop.video ? `<video src="${prop.video}" controls style="width:100%; max-height:120px; border-radius:6px; margin-top:4px;"></video>` : '';

        const popupContent = `
          <div style="min-width: 180px; font-family: Inter, sans-serif;">
            <img src="${prop.image || './assets/villa.jpg'}" style="width: 100%; height: 100px; object-fit: cover; border-radius: 8px; margin-bottom: 6px;" />
            <h4 style="margin: 0; font-size: 0.95rem; font-weight: 700;">${prop.title}</h4>
            <p style="margin: 4px 0; color: #6366f1; font-weight: 600;">₹${Number(prop.price).toLocaleString('en-IN')}</p>
            <p style="margin: 0; font-size: 0.75rem; color: #64748b;">${prop.address}</p>
            ${videoElem}
          </div>
        `;

        marker.bindPopup(popupContent);
        markersGroup.addLayer(marker);
        bounds.extend([prop.lat, prop.lng]);
      }
    });

    if (props.length > 0 && bounds.isValid()) {
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15 });
    }
  }

  // Update Stats Counters
  function updateStats(props) {
    totalPropsCount.textContent = props.length;
    const totalVal = props.reduce((sum, p) => sum + Number(p.price || 0), 0);
    const inCrores = (totalVal / 10000000).toFixed(2);
    totalValueText.textContent = `₹${inCrores} Cr`;
    forSaleCount.textContent = props.filter(p => p.status === 'sale').length;
    forRentCount.textContent = props.filter(p => p.status === 'rent').length;
    
    const soldCountElem = document.getElementById('stat-sold-props');
    if (soldCountElem) {
      soldCountElem.textContent = props.filter(p => p.status === 'sold').length;
    }
  }

  // --- Modal Open/Close Controls ---
  async function openPropertyModal(id = null) {
    if (!currentUser) {
      alert('Please Sign In to log or edit property details.');
      openAuthModal();
      return;
    }

    activeEditingId = id;
    currentImageBase64 = null;
    currentVideoBase64 = null;
    videoPreviewWrapper.style.display = 'none';
    uploadedVideoPreview.src = '';
    modalBackdrop.classList.add('active');

    if (id) {
      // Edit Mode
      modalTitle.textContent = 'Edit Property Details';
      const prop = await window.propertyDB.getPropertyById(id);
      if (prop) {
        document.getElementById('prop-title').value = prop.title || '';
        document.getElementById('prop-price').value = prop.price || '';
        document.getElementById('prop-status').value = prop.status || 'sale';
        document.getElementById('prop-type').value = prop.type || 'Villa';
        document.getElementById('prop-visibility').value = prop.visibility || 'public';
        
        // Parse referred string if contains broker name
        if (prop.referredBy && prop.referredBy.startsWith('Agent / Broker')) {
          document.getElementById('prop-referred').value = 'Agent / Broker';
          const namePart = prop.referredBy.replace('Agent / Broker - ', '');
          document.getElementById('prop-broker-name').value = namePart === 'Agent / Broker' ? '' : namePart;
        } else {
          document.getElementById('prop-referred').value = prop.referredBy || 'Direct / None';
          document.getElementById('prop-broker-name').value = '';
        }

        document.getElementById('prop-beds').value = prop.bedrooms || 2;
        document.getElementById('prop-baths').value = prop.bathrooms || 2;
        document.getElementById('prop-kitchens').value = prop.kitchens || 1;
        document.getElementById('prop-sqft').value = prop.areaSqFt || '';
        if (prop.areaSqFt && prop.price) {
          document.getElementById('prop-rate-sqft').value = Math.round(prop.price / prop.areaSqFt);
        } else {
          document.getElementById('prop-rate-sqft').value = '';
        }
        document.getElementById('prop-description').value = prop.description || '';
        
        currentImageBase64 = prop.image;
        previewImg.src = prop.image;
        previewImg.style.display = 'block';
        videoFeed.style.display = 'none';

        if (prop.video) {
          currentVideoBase64 = prop.video;
          uploadedVideoPreview.src = prop.video;
          videoPreviewWrapper.style.display = 'block';
        }

        activeGeoCoordinates = { lat: prop.lat, lng: prop.lng, address: prop.address };
        geoAddressText.textContent = prop.address || 'Address Tagged';
        geoCoordsText.textContent = `Lat: ${prop.lat?.toFixed(5)}, Lng: ${prop.lng?.toFixed(5)}`;
      }
    } else {
      // Create Mode
      modalTitle.textContent = 'Log Property via Camera, GPS & Video';
      propertyForm.reset();
      previewImg.style.display = 'none';
      videoFeed.style.display = 'block';

      // Start Camera Stream
      await window.cameraGeoManager.startCamera(videoFeed);

      // Fetch Geolocation automatically
      await fetchGeoLocation();
    }

    toggleResidentialFields();
    toggleBrokerNameField();
  }

  function closeModal() {
    window.cameraGeoManager.stopCamera();
    modalBackdrop.classList.remove('active');
    activeEditingId = null;
  }

  modalCloseBtn.addEventListener('click', closeModal);
  cancelModalBtn.addEventListener('click', closeModal);

  // --- Camera Capture, Photo Upload & Video Upload Controls ---
  shutterBtn.addEventListener('click', () => {
    const dataUrl = window.cameraGeoManager.capturePhoto(videoFeed);
    currentImageBase64 = dataUrl;
    previewImg.src = dataUrl;
    previewImg.style.display = 'block';
    videoFeed.style.display = 'none';
    window.cameraGeoManager.stopCamera();
  });

  retakeBtn.addEventListener('click', async () => {
    previewImg.style.display = 'none';
    videoFeed.style.display = 'block';
    currentImageBase64 = null;
    await window.cameraGeoManager.startCamera(videoFeed);
  });

  fileUploadInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (evt) => {
        currentImageBase64 = evt.target.result;
        previewImg.src = currentImageBase64;
        previewImg.style.display = 'block';
        videoFeed.style.display = 'none';
        window.cameraGeoManager.stopCamera();
      };
      reader.readAsDataURL(file);
    }
  });

  // Video Upload Handler
  videoUploadInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (evt) => {
        currentVideoBase64 = evt.target.result;
        uploadedVideoPreview.src = currentVideoBase64;
        videoPreviewWrapper.style.display = 'block';
      };
      reader.readAsDataURL(file);
    }
  });

  removeVideoBtn.addEventListener('click', () => {
    currentVideoBase64 = null;
    uploadedVideoPreview.src = '';
    videoPreviewWrapper.style.display = 'none';
  });

  // --- Geo Location Tracking ---
  async function fetchGeoLocation() {
    geoAddressText.textContent = 'Acquiring GPS coordinates...';
    geoCoordsText.textContent = 'Locating...';
    try {
      const location = await window.cameraGeoManager.getCurrentLocation();
      activeGeoCoordinates = location;
      geoAddressText.textContent = location.address || 'Location Tagged';
      geoCoordsText.textContent = `Lat: ${location.lat.toFixed(5)}, Lng: ${location.lng.toFixed(5)}`;

      // Auto-populate Title field if empty
      const titleInput = document.getElementById('prop-title');
      if (titleInput && (!titleInput.value || titleInput.value.trim() === '')) {
        const shortAddr = location.address ? location.address.split(',')[0] : 'Property Listing';
        titleInput.value = `${shortAddr} ${document.getElementById('prop-type').value || 'Listing'}`;
      }
    } catch (err) {
      geoAddressText.textContent = 'GPS location failed. Defaulting location.';
    }
  }

  refreshGeoBtn.addEventListener('click', fetchGeoLocation);

  // --- Property Form Submit (Create & Update) ---
  propertyForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    if (!currentUser) {
      alert('Authentication required to save properties.');
      openAuthModal();
      return;
    }

    const title = document.getElementById('prop-title').value;
    const price = Number(document.getElementById('prop-price').value);
    const status = document.getElementById('prop-status').value;
    const type = document.getElementById('prop-type').value;
    const visibility = document.getElementById('prop-visibility').value;
    
    let referredBy = document.getElementById('prop-referred').value;
    const brokerName = document.getElementById('prop-broker-name').value.trim();
    if (referredBy === 'Agent / Broker' && brokerName) {
      referredBy = `Agent / Broker - ${brokerName}`;
    }

    const areaSqFt = Number(document.getElementById('prop-sqft').value);
    const isLandPlot = type.toLowerCase().includes('plot') || type.toLowerCase().includes('land');
    const bedrooms = isLandPlot ? 0 : Number(document.getElementById('prop-beds').value);
    const bathrooms = isLandPlot ? 0 : Number(document.getElementById('prop-baths').value);
    const kitchens = isLandPlot ? 0 : Number(document.getElementById('prop-kitchens').value);
    const description = document.getElementById('prop-description').value;

    const propertyObject = {
      id: activeEditingId || null,
      title,
      price,
      status,
      type,
      visibility,
      referredBy,
      bedrooms,
      bathrooms,
      kitchens,
      areaSqFt,
      description,
      image: currentImageBase64 || './assets/villa.jpg',
      video: currentVideoBase64 || '',
      lat: activeGeoCoordinates.lat,
      lng: activeGeoCoordinates.lng,
      address: activeGeoCoordinates.address || `${activeGeoCoordinates.lat.toFixed(4)}, ${activeGeoCoordinates.lng.toFixed(4)}`
    };

    try {
      await window.propertyDB.saveProperty(propertyObject);
      closeModal();
      await refreshData();
    } catch (err) {
      alert('Save failed: ' + err.message);
    }
  });

  // --- Live Search & Filters ---
  const searchInput = document.getElementById('global-search-input');
  const typeFilter = document.getElementById('filter-type');
  const statusFilter = document.getElementById('filter-status');

  function applyFilters() {
    const query = searchInput.value.toLowerCase();
    const selectedType = typeFilter.value;
    const selectedStatus = statusFilter.value;

    const filtered = properties.filter(p => {
      const matchesSearch = p.title.toLowerCase().includes(query) || (p.address && p.address.toLowerCase().includes(query));
      const matchesType = selectedType === 'all' || p.type === selectedType;
      const matchesStatus = selectedStatus === 'all' || p.status === selectedStatus;
      return matchesSearch && matchesType && matchesStatus;
    });

    renderPropertyList(filtered);
    renderMapMarkers(filtered);
  }

  searchInput.addEventListener('input', applyFilters);
  typeFilter.addEventListener('change', applyFilters);
  statusFilter.addEventListener('change', applyFilters);

  // --- CSV Data Export ---
  const exportBtn = document.getElementById('export-csv-btn');
  exportBtn.addEventListener('click', async () => {
    const allData = await window.propertyDB.getAllProperties();
    if (allData.length === 0) {
      alert('No property data available to export.');
      return;
    }

    const headers = ['ID', 'Title', 'Price', 'Status', 'Type', 'Bedrooms', 'Bathrooms', 'AreaSqFt', 'Latitude', 'Longitude', 'Address', 'CreatedBy', 'CreatedAt'];
    const csvRows = [headers.join(',')];

    allData.forEach(p => {
      const row = [
        `"${p.id}"`,
        `"${p.title.replace(/"/g, '""')}"`,
        p.price,
        `"${p.status}"`,
        `"${p.type}"`,
        p.bedrooms,
        p.bathrooms,
        p.areaSqFt,
        p.lat,
        p.lng,
        `"${(p.address || '').replace(/"/g, '""')}"`,
        `"${p.createdBy || 'System'}"`,
        `"${p.createdAt}"`
      ];
      csvRows.push(row.join(','));
    });

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.setAttribute('href', url);
    a.setAttribute('download', `Geo_RealEstate_Properties_${new Date().toISOString().slice(0,10)}.csv`);
    a.click();
  });

  // Initialize Map and Load Initial Data
  initMap();
  await refreshData();
});
