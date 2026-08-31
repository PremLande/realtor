/**
 * Camera & Geolocation Module
 * Controls WebRTC video stream, canvas photo capture, device GPS, and reverse geocoding
 */

class CameraGeoManager {
  constructor() {
    this.mediaStream = null;
    this.currentLat = null;
    this.currentLng = null;
    this.currentAddress = '';
    this.capturedImageData = null;
  }

  // Start live device camera stream
  async startCamera(videoElement) {
    try {
      if (this.mediaStream) {
        this.stopCamera();
      }

      const constraints = {
        video: {
          facingMode: { ideal: 'environment' }, // Prefer rear camera on mobile
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      };

      this.mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
      videoElement.srcObject = this.mediaStream;
      await videoElement.play();
      return true;
    } catch (err) {
      console.warn('Live camera access failed/refused. Fallback to file input:', err);
      return false;
    }
  }

  // Stop camera stream
  stopCamera() {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(track => track.stop());
      this.mediaStream = null;
    }
  }

  // Capture snapshot from video stream to base64 Data URL
  capturePhoto(videoElement) {
    const canvas = document.createElement('canvas');
    canvas.width = videoElement.videoWidth || 1280;
    canvas.height = videoElement.videoHeight || 720;

    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoElement, 0, 0, canvas.width, canvas.height);

    this.capturedImageData = canvas.toDataURL('image/jpeg', 0.85);
    return this.capturedImageData;
  }

  // Get GPS Geo Coordinates via navigator.geolocation
  async getCurrentLocation() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Geolocation is not supported by your browser'));
        return;
      }

      const options = {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      };

      navigator.geolocation.getCurrentPosition(
        async (position) => {
          this.currentLat = position.coords.latitude;
          this.currentLng = position.coords.longitude;
          
          // Reverse geocode to get human-readable address string
          try {
            this.currentAddress = await this.reverseGeocode(this.currentLat, this.currentLng);
          } catch (e) {
            this.currentAddress = `Lat: ${this.currentLat.toFixed(4)}, Lng: ${this.currentLng.toFixed(4)}`;
          }

          resolve({
            lat: this.currentLat,
            lng: this.currentLng,
            accuracy: position.coords.accuracy,
            address: this.currentAddress
          });
        },
        (error) => {
          console.warn('Geolocation lookup error:', error.message);
          // Fallback location if permission denied (e.g. San Francisco default)
          this.currentLat = 37.7749;
          this.currentLng = -122.4194;
          this.currentAddress = 'Default Location (San Francisco, CA)';
          resolve({
            lat: this.currentLat,
            lng: this.currentLng,
            accuracy: null,
            address: this.currentAddress,
            isFallback: true
          });
        },
        options
      );
    });
  }

  // Reverse Geocoding using Google Maps Geocoding API with OpenStreetMap Nominatim fallback
  async reverseGeocode(lat, lng) {
    const googleApiKey = 'AIzaSyDZvQz6ksKTJGOU1yshuD6fCe-HDFW09HM';
    try {
      const response = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${googleApiKey}`
      );
      if (response.ok) {
        const data = await response.json();
        if (data.results && data.results.length > 0) {
          return data.results[0].formatted_address;
        }
      }
    } catch (err) {
      console.warn('Google Reverse geocode error:', err);
    }

    // Free OpenStreetMap Nominatim Fallback
    try {
      const osmRes = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`
      );
      if (osmRes.ok) {
        const osmData = await osmRes.json();
        if (osmData.display_name) {
          return osmData.display_name;
        }
      }
    } catch (e) {
      console.warn('OSM Nominatim fallback error:', e);
    }

    return `Lat: ${lat.toFixed(5)}, Lng: ${lng.toFixed(5)}`;
  }
}

window.cameraGeoManager = new CameraGeoManager();
