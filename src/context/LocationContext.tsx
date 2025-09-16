import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from './AuthContext';
import { db } from '../firebase';
import {
  addDoc,
  collection,
  doc as fsDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';

const LOCATION_TASK_NAME = 'background-location-task';

// Google Distance Matrix API based distance calculation
const GOOGLE_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY as string | undefined;

// Debug: Log environment variables (remove in production)
console.log('Environment variables check:');
console.log('EXPO_PUBLIC_GOOGLE_MAPS_API_KEY:', GOOGLE_API_KEY ? 'Set' : 'Not set');
console.log('All EXPO_PUBLIC_ vars:', Object.keys(process.env).filter(key => key.startsWith('EXPO_PUBLIC_')));
const getDrivingDistanceKm = async (
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number
): Promise<number | null> => {
  if (!GOOGLE_API_KEY) {
    console.warn('Google Distance API failed or not configured; distance not accumulated');
    return null;
  }
  
  const url = `https://maps.googleapis.com/maps/api/distancematrix/json?units=metric&origins=${encodeURIComponent(
    `${originLat},${originLng}`
  )}&destinations=${encodeURIComponent(`${destLat},${destLng}`)}&mode=driving&key=${GOOGLE_API_KEY}`;
  
  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.warn(`Google Distance API request failed: ${res.status} ${res.statusText}`);
      return null;
    }
    
    const data = await res.json();
    const el = data?.rows?.[0]?.elements?.[0];
    
    if (el?.status === 'OK' && el?.distance?.value != null) {
      const distanceKm = el.distance.value / 1000; // meters to km
      console.log(`Distance calculated: ${distanceKm.toFixed(2)} km (Google)`);
      return distanceKm;
    } else {
      console.warn(`Google Distance API error: ${el?.status || 'Unknown error'}`);
      return null;
    }
  } catch (error) {
    console.warn('Google Distance API request failed:', error);
    return null;
  }
};

interface LocationData {
  latitude: number;
  longitude: number;
  timestamp: number;
  accuracy?: number;
}

interface LocationContextType {
  currentLocation: LocationData | null;
  isTracking: boolean;
  totalDistance: number;
  startTracking: () => Promise<void>;
  stopTracking: () => Promise<void>;
  getLocationHistory: () => Promise<LocationData[]>;
  // Unified tracking (combines regular and live tracking)
  startUnifiedTracking: () => Promise<void>;
  stopUnifiedTracking: () => Promise<void>;
  // Live tracking features (legacy)
  startLiveTracking: () => Promise<void>;
  stopLiveTracking: () => Promise<void>;
  isLiveTracking: boolean;
  liveUsers: Array<{
    userId: string;
    name: string;
    location: LocationData;
    lastUpdate: number;
  }>;
  // Admin functions
  getLiveTrackingUsers: () => Promise<void>;
}

const LocationContext = createContext<LocationContextType | undefined>(undefined);

export const useLocation = () => {
  const context = useContext(LocationContext);
  if (!context) {
    throw new Error('useLocation must be used within a LocationProvider');
  }
  return context;
};

// Define the background task
TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }) => {
  if (error) {
    console.error('Background location task error:', error);
    return;
  }
  if (data) {
    const { locations } = data as { locations: Location.LocationObject[] };
    console.log('Received new locations', locations);
    
    // Store locations locally
    locations.forEach(async (location) => {
      const locationData: LocationData = {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        timestamp: location.timestamp,
        accuracy: location.coords.accuracy || undefined,
      };
      
      try {
        // Get existing locations
        const existingData = await AsyncStorage.getItem('locationHistory');
        const locationHistory: LocationData[] = existingData ? JSON.parse(existingData) : [];
        
        // Calculate and accumulate distance via Google Distance Matrix API
        if (locationHistory.length > 0) {
          const prevLocation = locationHistory[locationHistory.length - 1];
          const distanceKm = await getDrivingDistanceKm(
            prevLocation.latitude,
            prevLocation.longitude,
            locationData.latitude,
            locationData.longitude
          );
          if (distanceKm != null) {
            const currentTotalStr = await AsyncStorage.getItem('totalDistance');
            const currentTotal = currentTotalStr ? parseFloat(currentTotalStr) : 0;
            const newTotal = currentTotal + distanceKm;
            await AsyncStorage.setItem('totalDistance', newTotal.toString());
            console.log(`Distance calculated: ${distanceKm.toFixed(2)} km (Google)`);
          } else {
            console.warn('Google Distance API failed or not configured; distance not accumulated');
          }
        }

        // Add new location
        locationHistory.push(locationData);
        
        // Keep only last 1000 locations to manage storage
        if (locationHistory.length > 1000) {
          locationHistory.splice(0, locationHistory.length - 1000);
        }
        
        await AsyncStorage.setItem('locationHistory', JSON.stringify(locationHistory));

        // Persist to Firestore (locations history and optional live tracking doc)
        try {
          const userStr = await AsyncStorage.getItem('user');
          if (userStr) {
            const userObj = JSON.parse(userStr);
            const historyDoc = {
              user_id: userObj.id,
              latitude: locationData.latitude,
              longitude: locationData.longitude,
              timestamp: locationData.timestamp,
              accuracy: locationData.accuracy ?? null,
              created_at: serverTimestamp(),
              is_live_tracking: true,
            };
            await addDoc(collection(db, 'locations'), historyDoc);
            // Update live tracking document if active
            const liveStatus = await AsyncStorage.getItem(`liveTracking_${userObj.id}`);
            if (liveStatus === 'true') {
              await setDoc(
                fsDoc(db, 'live_tracking', userObj.id),
                {
                  user_id: userObj.id,
                  name: userObj.name,
                  latitude: locationData.latitude,
                  longitude: locationData.longitude,
                  accuracy: locationData.accuracy ?? null,
                  last_update: serverTimestamp(),
                  timestamp: locationData.timestamp,
                },
                { merge: true }
              );
            }
          }
        } catch (persistErr) {
          console.error('Failed to persist location to Firestore:', persistErr);
        }
        
      } catch (error) {
        console.error('Error storing location:', error);
      }
    });
  }
});

interface LocationProviderProps {
  children: ReactNode;
}

export const LocationProvider: React.FC<LocationProviderProps> = ({ children }) => {
  const [currentLocation, setCurrentLocation] = useState<LocationData | null>(null);
  const [isTracking, setIsTracking] = useState(false);
  const [totalDistance, setTotalDistance] = useState(0);
  // Live tracking states
  const [isLiveTracking, setIsLiveTracking] = useState(false);
  const [liveUsers, setLiveUsers] = useState<Array<{
    userId: string;
    name: string;
    location: LocationData;
    lastUpdate: number;
  }>>([]);
  const [liveTrackingInterval, setLiveTrackingInterval] = useState<ReturnType<typeof setInterval> | null>(null);
  
  const { user } = useAuth();

  useEffect(() => {
    checkTrackingStatus();
    getCurrentLocation();
    calculateTotalDistance();
  }, [user]);

  const checkTrackingStatus = async () => {
    if (!user) return;
    
    try {
      const trackingStatus = await AsyncStorage.getItem(`tracking_${user.id}`);
      if (trackingStatus === 'true') {
        const isTaskRunning = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
        setIsTracking(isTaskRunning);
      }
    } catch (error) {
      console.error('Error checking tracking status:', error);
    }
  };

  const getCurrentLocation = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        console.log('Location permission not granted');
        return;
      }

      const location = await Location.getCurrentPositionAsync({});
      const locationData: LocationData = {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        timestamp: location.timestamp,
        accuracy: location.coords.accuracy || undefined,
      };
      
      setCurrentLocation(locationData);
    } catch (error) {
      console.error('Error getting current location:', error);
    }
  };

  const calculateTotalDistance = async () => {
    try {
      // Use accumulated value if present
      const totalDistanceStr = await AsyncStorage.getItem('totalDistance');
      if (totalDistanceStr) {
        setTotalDistance(parseFloat(totalDistanceStr));
        return;
      }

      // Optionally, backfill by calling Google API pairwise (can be heavy); skipping by default
      setTotalDistance(0);
    } catch (error) {
      console.error('Error calculating total distance:', error);
    }
  };

  // calculateDistance function moved to top level for background task access

  const startTracking = async (): Promise<void> => {
    if (!user) return;

    try {
      const { status: foregroundStatus } = await Location.requestForegroundPermissionsAsync();
      if (foregroundStatus !== 'granted') {
        throw new Error('Foreground location permission not granted');
      }

      const { status: backgroundStatus } = await Location.requestBackgroundPermissionsAsync();
      if (backgroundStatus !== 'granted') {
        console.warn('Background location permission not granted, tracking may be limited');
      }

      await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
        accuracy: Location.Accuracy.High,
        timeInterval: 30000, // 30 seconds
        distanceInterval: 10, // 10 meters
      });

      await AsyncStorage.setItem(`tracking_${user.id}`, 'true');
      setIsTracking(true);
    } catch (error) {
      console.error('Error starting location tracking:', error);
      throw error;
    }
  };

  const stopTracking = async (): Promise<void> => {
    if (!user) return;

    try {
      const hasStarted = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
      if (hasStarted) {
        await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
      }
      
      await AsyncStorage.setItem(`tracking_${user.id}`, 'false');
      setIsTracking(false);
    } catch (error) {
      console.error('Error stopping location tracking:', error);
      throw error;
    }
  };

  const getLocationHistory = async (): Promise<LocationData[]> => {
    try {
      const historyData = await AsyncStorage.getItem('locationHistory');
      return historyData ? JSON.parse(historyData) : [];
    } catch (error) {
      console.error('Error getting location history:', error);
      return [];
    }
  };

  // Unified tracking function that combines both regular and live tracking
  const startUnifiedTracking = async (): Promise<void> => {
    if (!user) return;

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        throw new Error('Location permission not granted');
      }

      // Start background location tracking for distance calculation
      await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 60000, // 60 seconds (1 minute)
        distanceInterval: 50, // 50 meters
        foregroundService: {
          notificationTitle: 'Location Tracking Active',
          notificationBody: 'Your location is being tracked for distance calculation',
          notificationColor: '#4CAF50',
        },
      });

      // Mark live tracking active in Firestore for admin visibility
      await setDoc(
        fsDoc(db, 'live_tracking', user.id),
        {
          user_id: user.id,
          name: user.name,
          is_active: true,
          started_at: serverTimestamp(),
          last_update: serverTimestamp(),
          latitude: null,
          longitude: null,
          accuracy: null,
        },
        { merge: true }
      );

      // Start sending location updates every 60 seconds for live tracking
      const interval = setInterval(async () => {
        try {
          const location = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.High,
          });

          const locationData: LocationData = {
            latitude: location.coords.latitude,
            longitude: location.coords.longitude,
            timestamp: location.timestamp,
            accuracy: location.coords.accuracy || undefined,
          };

          setCurrentLocation(locationData);

          // Update live tracking doc and save to locations collection
          try {
            await setDoc(
              fsDoc(db, 'live_tracking', user.id),
              {
                latitude: locationData.latitude,
                longitude: locationData.longitude,
                accuracy: locationData.accuracy ?? null,
                last_update: serverTimestamp(),
                timestamp: locationData.timestamp,
              },
              { merge: true }
            );
            await addDoc(collection(db, 'locations'), {
              user_id: user.id,
              latitude: locationData.latitude,
              longitude: locationData.longitude,
              timestamp: locationData.timestamp,
              accuracy: locationData.accuracy ?? null,
              created_at: serverTimestamp(),
              is_live_tracking: true,
            });
          } catch (err) {
            console.error('Failed to update Firestore live location:', err);
          }

        } catch (error) {
          console.error('Error getting live location:', error);
        }
      }, 60000); // Update every 60 seconds (1 minute)

      setLiveTrackingInterval(interval);
      setIsTracking(true);
      setIsLiveTracking(true);
      await AsyncStorage.setItem(`tracking_${user.id}`, 'true');
      await AsyncStorage.setItem(`liveTracking_${user.id}`, 'true');

    } catch (error) {
      console.error('Error starting unified tracking:', error);
      throw error;
    }
  };

  const stopUnifiedTracking = async (): Promise<void> => {
    if (!user) return;

    try {
      // Stop background location tracking
      await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);

      // Mark live tracking inactive in Firestore
      await setDoc(
        fsDoc(db, 'live_tracking', user.id),
        { is_active: false, stopped_at: serverTimestamp() },
        { merge: true }
      );

      // Clear interval
      if (liveTrackingInterval) {
        clearInterval(liveTrackingInterval);
        setLiveTrackingInterval(null);
      }

      setIsTracking(false);
      setIsLiveTracking(false);
      await AsyncStorage.setItem(`tracking_${user.id}`, 'false');
      await AsyncStorage.setItem(`liveTracking_${user.id}`, 'false');

    } catch (error) {
      console.error('Error stopping unified tracking:', error);
      throw error;
    }
  };

  // Legacy functions for backward compatibility
  const startLiveTracking = async (): Promise<void> => {
    return startUnifiedTracking();
  };

  const stopLiveTracking = async (): Promise<void> => {
    return stopUnifiedTracking();
  };

  const getLiveTrackingUsers = async (): Promise<void> => {
    if (!user || user.role !== 'admin') return;

    try {
      // Try to get all live tracking documents without complex queries first
      const snap = await getDocs(collection(db, 'live_tracking'));
      const allUsers = snap.docs.map(d => d.data() as any);
      
      // Filter for active users with recent updates
      const twoMinutesAgo = Date.now() - 2 * 60 * 1000;
      const activeUsers = allUsers.filter(u => {
        if (!u.is_active || !u.latitude || !u.longitude) return false;
        
        const lastUpdate = u.last_update instanceof Timestamp 
          ? u.last_update.toMillis() 
          : (u.last_update ? new Date(u.last_update).getTime() : 0);
        
        return lastUpdate > twoMinutesAgo;
      });

      const users = activeUsers.map(u => ({
        userId: u.user_id,
        name: u.name,
        location: {
          latitude: u.latitude,
          longitude: u.longitude,
          timestamp: u.timestamp,
          accuracy: u.accuracy ?? undefined,
        },
        lastUpdate: u.last_update instanceof Timestamp
          ? u.last_update.toMillis()
          : (u.last_update ? new Date(u.last_update).getTime() : Date.now()),
      }));
      
      setLiveUsers(users);
    } catch (error) {
      console.error('Error getting live tracking users:', error);
      // Set empty array on error to prevent UI issues
      setLiveUsers([]);
    }
  };

  // Check live tracking status on app start
  useEffect(() => {
    const checkLiveTrackingStatus = async () => {
      if (!user) return;
      
      try {
        const liveTrackingStatus = await AsyncStorage.getItem(`liveTracking_${user.id}`);
        if (liveTrackingStatus === 'true') {
          // Restart unified tracking if it was active
          await startUnifiedTracking();
        }
      } catch (error) {
        console.error('Error checking live tracking status:', error);
      }
    };

    checkLiveTrackingStatus();

    // For admin, start polling for live users
    if (user?.role === 'admin') {
      const adminInterval = setInterval(getLiveTrackingUsers, 15000); // Poll every 15 seconds
      return () => clearInterval(adminInterval);
    }
  }, [user]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (liveTrackingInterval) {
        clearInterval(liveTrackingInterval);
      }
    };
  }, [liveTrackingInterval]);

  return (
    <LocationContext.Provider
      value={{
        currentLocation,
        isTracking,
        totalDistance,
        startTracking,
        stopTracking,
        getLocationHistory,
        // Unified tracking (replaces both regular and live tracking)
        startUnifiedTracking,
        stopUnifiedTracking,
        // Legacy live tracking (for backward compatibility)
        startLiveTracking,
        stopLiveTracking,
        isLiveTracking,
        liveUsers,
        getLiveTrackingUsers,
      }}
    >
      {children}
    </LocationContext.Provider>
  );
};

export default LocationProvider;