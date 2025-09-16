import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  ScrollView,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { db } from '../../src/firebase';
import { collection, addDoc, doc, getDoc } from 'firebase/firestore';
import { MapView, Marker, PROVIDER_GOOGLE } from '../components/SimpleMapComponent';
import { useAuth } from '../../src/context/AuthContext';
import { useLocation } from '../../src/context/LocationContext';
import { useTheme } from '../../src/context/ThemeContext';
import Icon from '@expo/vector-icons/MaterialIcons';
import Constants from 'expo-constants';

const { width, height } = Dimensions.get('window');

// Directly set your Google Maps API key here
const apiKey = "AIzaSyBbYp58aw_mEJuQzEvG-YMAUBvzf8l7kY0";

// Category color mapping
const getCategoryColor = (category: string): string => {
  const colors: { [key: string]: string } = {
    'School': '#FF6B6B',      // Red
    'College': '#4ECDC4',     // Teal
    'University': '#45B7D1',  // Blue
    'Institute': '#96CEB4',   // Green
    'Academy': '#FFEAA7',     // Yellow
    'Training': '#DDA0DD',    // Plum
    'Education': '#98D8C8',   // Mint
    'Learning': '#F7DC6F',    // Gold
    'General': '#95A5A6',     // Gray
    'Other': '#000000ff',       // Light Gray
  };
  
  // Find matching color or return default
  for (const [key, color] of Object.entries(colors)) {
    if (category.toLowerCase().includes(key.toLowerCase())) {
      return color;
    }
  }
  
  return colors['General']; // Default color
};

interface Organization {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  city: string;
  state: string;
  category: string;
  contact?: string;
  description?: string;
  // Additional fields from CSV
  type?: string;
  ratings?: string;
  star?: string;
  website?: string;
  status?: string;
  pulseCode?: string;
  numberOfStudents?: string;
  currentPublicationName?: string;
  decisionMakerName?: string;
  phoneDM?: string;
  ho?: string;
  currentStatusDetails?: string;
  demo?: string;
  assignee?: string;
  whatsapp?: string;
  eventTitle?: string;
  startDate?: string;
  startTime?: string;
  endDate?: string;
  endTime?: string;
  location?: string;
  guests?: string;
  beforeSchool?: string;
  afterSchool?: string;
  addOns?: string;
}

const MapsScreen: React.FC = () => {
  const { user } = useAuth();
  const { 
    currentLocation 
  } = useLocation();
  const { theme } = useTheme();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [filteredOrganizations, setFilteredOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrg, setSelectedOrg] = useState<Organization | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showMeetingForm, setShowMeetingForm] = useState(false);
  const [assignedOrganizations, setAssignedOrganizations] = useState<Organization[]>([]);
  const [userAssignedData, setUserAssignedData] = useState<{
    cities: string[];
    areas: string[];
  } | null>(null);
  const [meetingData, setMeetingData] = useState({
    title: '',
    description: '',
    scheduledTime: '',
  });

  useEffect(() => {
    if (user) {
      loadUserAssignedData();
    }
  }, [user]);

  useEffect(() => {
    if (userAssignedData) {
    loadOrganizations();
    }
  }, [userAssignedData]);

  useEffect(() => {
    // For now, show all organizations to debug the issue
    // Apply search filter only
    const filtered = organizations.filter((org) => {
      if (!searchQuery) return true;
      return (
        org.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        org.city.toLowerCase().includes(searchQuery.toLowerCase()) ||
        org.category.toLowerCase().includes(searchQuery.toLowerCase())
      );
    });
    
    console.log('Total organizations loaded:', organizations.length);
    console.log('Filtered organizations:', filtered.length);
    
    setFilteredOrganizations(filtered);
  }, [organizations, searchQuery]);

  useEffect(() => {
    // Filter organizations based on user's assigned cities and areas
    if (userAssignedData && organizations.length > 0) {
      console.log('User assigned data:', userAssignedData);
      console.log('Sample organization cities:', organizations.slice(0, 3).map(org => org.city));
      console.log('Sample organization states:', organizations.slice(0, 3).map(org => org.state));
      
      if (userAssignedData.cities.length > 0 || userAssignedData.areas.length > 0) {
        const assigned = organizations.filter((org) => {
          const cityMatch = userAssignedData.cities.includes(org.city);
          const areaMatch = userAssignedData.areas.includes(org.state);
          return cityMatch || areaMatch;
        });
        console.log('Assigned organizations:', assigned.length);
        setAssignedOrganizations(assigned);
      } else {
        console.log('No assigned cities or areas, showing all organizations');
        setAssignedOrganizations(organizations);
      }
    }
  }, [organizations, userAssignedData]);

  const parseJSONData = (jsonText: string): Organization[] => {
    try {
      const data = JSON.parse(jsonText);
      console.log('Parsed JSON response:', data);
      
      if (!data.results || !Array.isArray(data.results)) {
        console.log('No results array found in response');
        return [];
      }
      
      const organizations: Organization[] = [];
      
      // Parse data from JSON results
      data.results.forEach((item: any, index: number) => {
        // Parse coordinates from the Co-ordinates field
        const coordinates = item['Co-ordinates'] || '';
        const coordParts = coordinates.split(',').map((coord: string) => coord.trim());
        const latitude = parseFloat(coordParts[0]) || 0;
        const longitude = parseFloat(coordParts[1]) || 0;
        
        // Map JSON fields to Organization object
        const org: Organization = {
          id: `org_${index}`,
          name: item.Title || 'Unknown Organization',
          address: coordinates || 'Address not available',
          latitude: latitude,
          longitude: longitude,
          city: item.City || 'Unknown City',
          state: item.area || 'Unknown State', // using 'area' as state
          category: item.Category || 'General',
          contact: item.Phone || '',
          description: item.Title || '',
          
          // Additional fields from JSON
          type: item.Type || '',
          ratings: item.Ratings || '',
          star: item.Star || '',
          website: item.Website || '',
          status: item.Status || '',
          pulseCode: item['Pulse Code'] || '',
          numberOfStudents: item['Number of students'] || '',
          currentPublicationName: item['Current Publication name '] || '',
          decisionMakerName: item['Decision Maker Name'] || '',
          phoneDM: item['Phone (DM)'] || '',
          ho: item.HO || '',
          currentStatusDetails: item['Current Status Details'] || '',
          demo: item.Demo || '',
          assignee: item.Asignee || '',
          whatsapp: item.Whatsapp || '',
          eventTitle: item['Event Title'] || '',
          startDate: item['Start Date'] || '',
          startTime: item['Start Time'] || '',
          endDate: item['End Date'] || '',
          endTime: item['End Time'] || '',
          location: item.Location || '',
          guests: item.Guests || '',
          beforeSchool: item['Before School'] || '',
          afterSchool: item['After School'] || '',
          addOns: item['Add-ons'] || '',
        };
        
        // Only add if we have valid coordinates
        if (org.latitude !== 0 && org.longitude !== 0) {
          organizations.push(org);
        }
      });
      
      return organizations;
    } catch (error) {
      console.error('Error parsing JSON data:', error);
      return [];
    }
  };

  const loadUserAssignedData = async () => {
    if (!user) {
      // For testing, set empty assigned data so all orgs show up
      setUserAssignedData({
        cities: [],
        areas: [],
      });
      return;
    }
    
    try {
      const userDoc = await getDoc(doc(db, 'users', user.id || user.uid || ''));
      if (userDoc.exists()) {
        const userData = userDoc.data();
        const assignedCities = userData.assignedCities || [];
        const assignedAreas = userData.assignedAreas || [];
        
        console.log('Loaded user assigned cities:', assignedCities);
        console.log('Loaded user assigned areas:', assignedAreas);
        
        setUserAssignedData({
          cities: assignedCities,
          areas: assignedAreas,
        });
      } else {
        console.log('User document does not exist, showing all organizations');
        setUserAssignedData({
          cities: [],
          areas: [],
        });
      }
    } catch (error) {
      console.error('Error loading user assigned data:', error);
      // In case of error, show all organizations
      setUserAssignedData({
        cities: [],
        areas: [],
      });
    }
  };

  const loadOrganizations = async () => {
    try {
      setLoading(true);
      
      // Build URL with user's assigned cities and areas
      const cities = userAssignedData?.cities || [];
      const areas = userAssignedData?.areas || [];
      
      const key1 = cities.join(',');
      const key2 = areas.join(',');
      
      console.log('Loading organizations with cities:', cities);
      console.log('Loading organizations with areas:', areas);
      
      const url = `https://script.google.com/macros/s/AKfycbwVhNTYSzGBddUDDOMBw3vOTlNKdJA3859dwb5YO2eWgIzM6Ao3fNRw_wZDFep1_S19/exec?key1=${encodeURIComponent(key1)}&key2=${encodeURIComponent(key2)}`;
      
      console.log('Fetching from URL:', url);
      
      const response = await fetch(url);
      if (response.ok) {
        const jsonText = await response.text();
        console.log('Received JSON data length:', jsonText.length);
        
        const organizations = parseJSONData(jsonText);
        console.log('Parsed organizations count:', organizations.length);
        
        if (organizations.length > 0) {
          console.log('Sample organization:', organizations[0]);
        }
        
        setOrganizations(organizations);
      } else {
        console.error('Failed to fetch data:', response.status, response.statusText);
        Alert.alert('Error', 'Failed to load organization data');
      }
    } catch (error) {
      console.error('Error loading organizations:', error);
      Alert.alert('Error', 'Failed to load organization data');
    } finally {
      setLoading(false);
    }
  };

  const handleScheduleMeeting = () => {
    setShowDetails(false);
    setShowMeetingForm(true);
  };

  const submitMeeting = async () => {
    if (!meetingData.title || !meetingData.scheduledTime) {
      Alert.alert('Error', 'Please fill in all required fields');
      return;
    }

    try {
      await addDoc(collection(db, 'meetings'), {
        title: meetingData.title,
        description: meetingData.description || null,
        location_id: selectedOrg?.id,
        scheduled_time: new Date(meetingData.scheduledTime).toISOString(),
        attendees: [user?.email],
        status: 'pending',
        created_at: new Date(),
        created_by: user?.id || user?.email || 'anonymous',
      });
      Alert.alert('Success', 'Meeting request submitted for approval');
      setShowMeetingForm(false);
      setMeetingData({ title: '', description: '', scheduledTime: '' });
    } catch (error) {
      console.error('Error creating meeting:', error);
      Alert.alert('Error', 'Failed to create meeting');
    }
  };

  const getMarkerColor = (category: string) => {
    return getCategoryColor(category);
  };

  // Calculate map region based on organizations
  const getMapRegion = () => {
    if (filteredOrganizations.length === 0) {
      return {
        latitude: 12.9716, // Bangalore coordinates as default
        longitude: 77.5946,
        latitudeDelta: 0.1,
        longitudeDelta: 0.1,
      };
    }

    const latitudes = filteredOrganizations.map(org => org.latitude);
    const longitudes = filteredOrganizations.map(org => org.longitude);
    
    const minLat = Math.min(...latitudes);
    const maxLat = Math.max(...latitudes);
    const minLng = Math.min(...longitudes);
    const maxLng = Math.max(...longitudes);
    
    const centerLat = (minLat + maxLat) / 2;
    const centerLng = (minLng + maxLng) / 2;
    
    const deltaLat = Math.max(maxLat - minLat, 0.01) * 1.2; // Add some padding
    const deltaLng = Math.max(maxLng - minLng, 0.01) * 1.2;
    
    return {
      latitude: centerLat,
      longitude: centerLng,
      latitudeDelta: deltaLat,
      longitudeDelta: deltaLng,
    };
  };

  // filteredOrganizations is now managed as state

  if (loading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: theme.colors.background }]}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text style={[styles.loadingText, { color: theme.colors.text }]}>Loading organization data...</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      {/* Search Bar - Moved to Top */}
      <View style={styles.searchContainer}>
        <View style={[styles.searchBar, { backgroundColor: theme.colors.surface }]}>
          <Icon name="search" size={20} color={theme.colors.secondary} />
          <TextInput
            style={[styles.searchInput, { color: theme.colors.text }]}
            placeholder="Search organizations, cities, categories..."
            placeholderTextColor={theme.colors.secondary}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Icon name="clear" size={20} color={theme.colors.secondary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Assigned Areas Display - Compact Version */}
      {userAssignedData && (userAssignedData.cities.length > 0 || userAssignedData.areas.length > 0) && (
        <View style={[styles.assignedSectionCompact, { backgroundColor: theme.colors.surface }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.assignedScroll}>
            {userAssignedData.cities.map((city, index) => (
              <View key={`city_${index}`} style={[styles.assignedTag, { backgroundColor: '#E3F2FD' }]}>
                <Icon name="location-city" size={14} color="#1976D2" />
                <Text style={[styles.assignedTagText, { color: '#1976D2' }]}>{city}</Text>
            </View>
            ))}
            {userAssignedData.areas.map((area, index) => (
              <View key={`area_${index}`} style={[styles.assignedTag, { backgroundColor: '#E8F5E8' }]}>
                <Icon name="business" size={14} color="#2E7D32" />
                <Text style={[styles.assignedTagText, { color: '#2E7D32' }]}>{area}</Text>
                    </View>
            ))}
          </ScrollView>
                  </View>
      )}

      {/* No Assigned Areas Message */}
      {userAssignedData && userAssignedData.cities.length === 0 && userAssignedData.areas.length === 0 && (
        <View style={[styles.assignedSectionCompact, { backgroundColor: '#FFF3E0' }]}>
          <View style={styles.noAssignmentContainer}>
            <Icon name="info" size={20} color="#F57C00" />
            <Text style={[styles.noAssignmentText, { color: '#F57C00' }]}>
              No cities or areas assigned. Contact admin for assignment.
                  </Text>
          </View>
        </View>
      )}

      {/* Category Legend */}
      {filteredOrganizations.length > 0 && (
        <View style={[styles.legendContainer, { backgroundColor: theme.colors.surface }]}>
          <Text style={[styles.legendTitle, { color: theme.colors.text }]}>Categories:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.legendScroll}>
            {Array.from(new Set(filteredOrganizations.map(org => org.category))).map((category, index) => (
              <View key={index} style={styles.legendItem}>
                <View style={[styles.legendColor, { backgroundColor: getCategoryColor(category) }]} />
                <Text style={[styles.legendText, { color: theme.colors.text }]}>{category}</Text>
              </View>
              ))}
            </ScrollView>
          </View>
      )}

      {/* Google Maps with Markers */}
      <View style={styles.mapContainer}>
        {loading ? (
          <View style={styles.mapLoadingContainer}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text style={[styles.mapLoadingText, { color: theme.colors.text }]}>
              Loading organization data...
            </Text>
          </View>
        ) : filteredOrganizations.length === 0 ? (
          <View style={styles.mapLoadingContainer}>
            <Text style={[styles.mapLoadingText, { color: theme.colors.text }]}>
              No organizations found for your assigned areas.
            </Text>
            <Text style={[styles.noDataSubtext, { color: theme.colors.secondary }]}>
              Contact admin if you think this is an error.
            </Text>
          </View>
        ) : (
          <MapView
            key={`map-${filteredOrganizations.length}`} // Force re-render when data changes
            style={styles.map}
            provider={PROVIDER_GOOGLE}
            initialRegion={getMapRegion()}
          >
            {filteredOrganizations.map((org) => (
              <Marker
                key={`${org.id}-${org.latitude}-${org.longitude}`}
                coordinate={{
                  latitude: org.latitude,
                  longitude: org.longitude,
                }}
                title={org.name}
                description={`${org.category} • ${org.city}, ${org.state}`}
                pinColor={getMarkerColor(org.category)}
                onPress={() => {
                  setSelectedOrg(org);
                  setShowDetails(true);
                }}
              />
            ))}
          </MapView>
        )}
      </View>

      {/* Organization Details Modal */}
      <Modal
        visible={showDetails}
        animationType="slide"
        transparent
        onRequestClose={() => setShowDetails(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.colors.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
                {selectedOrg?.name}
              </Text>
              <TouchableOpacity onPress={() => setShowDetails(false)}>
                <Icon name="close" size={24} color={theme.colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody}>
              {/*<View style={styles.detailRow}>
                <Icon name="location-on" size={20} color={theme.colors.primary} />
                <Text style={[styles.detailText, { color: theme.colors.text }]}>
                  {selectedOrg?.address}
                </Text>
              </View>*/}

              <View style={styles.detailRow}>
                <Icon name="business" size={20} color={theme.colors.primary} />
                <Text style={[styles.detailText, { color: theme.colors.text }]}>
                  {selectedOrg?.category}
                </Text>
              </View>

              <View style={styles.detailRow}>
                <Icon name="location-city" size={20} color={theme.colors.primary} />
                <Text style={[styles.detailText, { color: theme.colors.text }]}>
                  {selectedOrg?.city}, {selectedOrg?.state}
                </Text>
              </View>

              {selectedOrg?.contact && (
                <View style={styles.detailRow}>
                  <Icon name="phone" size={20} color={theme.colors.primary} />
                  <Text style={[styles.detailText, { color: theme.colors.text }]}>
                    {selectedOrg.contact}
                  </Text>
                </View>
              )}

              {selectedOrg?.description && (
                <View style={styles.detailRow}>
                  <Icon name="info" size={20} color={theme.colors.primary} />
                  <Text style={[styles.detailText, { color: theme.colors.text }]}>
                    {selectedOrg.description}
                  </Text>
                </View>
              )}

              {/* Additional CSV Data */}
              {selectedOrg?.type && (
                <View style={styles.detailRow}>
                  <Icon name="category" size={20} color={theme.colors.primary} />
                  <Text style={[styles.detailText, { color: theme.colors.text }]}>
                    Type: {selectedOrg.type}
                  </Text>
                </View>
              )}

              {selectedOrg?.ratings && (
                <View style={styles.detailRow}>
                  <Icon name="star" size={20} color={theme.colors.primary} />
                  <Text style={[styles.detailText, { color: theme.colors.text }]}>
                    Ratings: {selectedOrg.ratings}
                  </Text>
                </View>
              )}

              {selectedOrg?.website && (
                <View style={styles.detailRow}>
                  <Icon name="web" size={20} color={theme.colors.primary} />
                  <Text style={[styles.detailText, { color: theme.colors.text }]}>
                    Website: {selectedOrg.website}
                  </Text>
                </View>
              )}

              {selectedOrg?.numberOfStudents && (
                <View style={styles.detailRow}>
                  <Icon name="school" size={20} color={theme.colors.primary} />
                  <Text style={[styles.detailText, { color: theme.colors.text }]}>
                    Students: {selectedOrg.numberOfStudents}
                  </Text>
                </View>
              )}

              {selectedOrg?.decisionMakerName && (
                <View style={styles.detailRow}>
                  <Icon name="person" size={20} color={theme.colors.primary} />
                  <Text style={[styles.detailText, { color: theme.colors.text }]}>
                    Decision Maker: {selectedOrg.decisionMakerName}
                  </Text>
                </View>
              )}

              {selectedOrg?.phoneDM && (
                <View style={styles.detailRow}>
                  <Icon name="phone" size={20} color={theme.colors.primary} />
                  <Text style={[styles.detailText, { color: theme.colors.text }]}>
                    DM Phone: {selectedOrg.phoneDM}
                  </Text>
                </View>
              )}

              {selectedOrg?.whatsapp && (
                <View style={styles.detailRow}>
                  <Icon name="chat" size={20} color={theme.colors.primary} />
                  <Text style={[styles.detailText, { color: theme.colors.text }]}>
                    WhatsApp: {selectedOrg.whatsapp}
                  </Text>
                </View>
              )}

              {selectedOrg?.eventTitle && (
                <View style={styles.detailRow}>
                  <Icon name="event" size={20} color={theme.colors.primary} />
                  <Text style={[styles.detailText, { color: theme.colors.text }]}>
                    Event: {selectedOrg.eventTitle}
                  </Text>
                </View>
              )}

              {selectedOrg?.startDate && selectedOrg?.startTime && (
                <View style={styles.detailRow}>
                  <Icon name="schedule" size={20} color={theme.colors.primary} />
                  <Text style={[styles.detailText, { color: theme.colors.text }]}>
                    Start: {selectedOrg.startDate} at {selectedOrg.startTime}
                  </Text>
                </View>
              )}
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.actionButton, { backgroundColor: theme.colors.primary }]}
                onPress={handleScheduleMeeting}
              >
                <Icon name="event" size={20} color="#fff" />
                <Text style={styles.actionButtonText}>Schedule Meeting</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Meeting Modal */}
      <Modal
        visible={showMeetingForm}
        animationType="slide"
        transparent
        onRequestClose={() => setShowMeetingForm(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.colors.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
                Schedule Meeting
              </Text>
              <TouchableOpacity onPress={() => setShowMeetingForm(false)}>
                <Icon name="close" size={24} color={theme.colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody}>
              <Text style={[styles.inputLabel, { color: theme.colors.text }]}>Meeting Title *</Text>
              <TextInput
                style={[styles.textInput, { borderColor: theme.colors.border, color: theme.colors.text }]}
                value={meetingData.title}
                onChangeText={(text) => setMeetingData({ ...meetingData, title: text })}
                placeholder="Enter meeting title"
                placeholderTextColor={theme.colors.secondary}
              />

              <Text style={[styles.inputLabel, { color: theme.colors.text }]}>Description</Text>
              <TextInput
                style={[styles.textArea, { borderColor: theme.colors.border, color: theme.colors.text }]}
                value={meetingData.description}
                onChangeText={(text) => setMeetingData({ ...meetingData, description: text })}
                placeholder="Enter meeting description"
                placeholderTextColor={theme.colors.secondary}
                multiline
                numberOfLines={3}
              />

              <Text style={[styles.inputLabel, { color: theme.colors.text }]}>Scheduled Time *</Text>
              <TextInput
                style={[styles.textInput, { borderColor: theme.colors.border, color: theme.colors.text }]}
                value={meetingData.scheduledTime}
                onChangeText={(text) => setMeetingData({ ...meetingData, scheduledTime: text })}
                placeholder="YYYY-MM-DD HH:MM"
                placeholderTextColor={theme.colors.secondary}
              />
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.actionButton, { backgroundColor: theme.colors.success }]}
                onPress={submitMeeting}
              >
                <Icon name="send" size={20} color="#fff" />
                <Text style={styles.actionButtonText}>Submit Request</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },
  header: {
    padding: 16,
    paddingBottom: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 16,
  },
  assignedSection: {
    margin: 16,
    marginTop: 0,
    padding: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  assignedSectionCompact: {
    marginHorizontal: 16,
    marginBottom: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  assignedTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
  },
  assignedScroll: {
    flexDirection: 'row',
  },
  assignedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginRight: 8,
  },
  assignedTagText: {
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 4,
  },
  searchContainer: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 16,
  },
  mapContainer: {
    flex: 1,
    marginTop: 4,
  },
  map: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  modalBody: {
    padding: 20,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  detailText: {
    marginLeft: 12,
    fontSize: 16,
    flex: 1,
  },
  modalActions: {
    padding: 20,
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
  },
  actionButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  inputLabel: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
    marginTop: 16,
  },
  textInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  textArea: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    height: 80,
    textAlignVertical: 'top',
  },
  noAssignmentContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  noAssignmentText: {
    marginLeft: 8,
    fontSize: 14,
    fontWeight: '500',
  },
  customMarker: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 5,
  },
  markerText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  legendContainer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  legendTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  legendScroll: {
    flexDirection: 'row',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 16,
  },
  legendColor: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginRight: 6,
  },
  legendText: {
    fontSize: 12,
    fontWeight: '500',
  },
  mapLoadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f5f5f5',
  },
  mapLoadingText: {
    marginTop: 16,
    fontSize: 16,
    fontWeight: '500',
  },
  noDataSubtext: {
    marginTop: 8,
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
});

export default MapsScreen;