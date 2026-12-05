// Must match Backend/constants/indiaStates.js exactly: lawyer matching compares these names.
export const INDIA_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan',
  'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
] as const;

// A few suggestions per state for the district box (any district can be typed).
export const DISTRICT_SUGGESTIONS: Record<string, string[]> = {
  Maharashtra: ['Mumbai City', 'Mumbai Suburban', 'Pune', 'Nagpur', 'Thane', 'Nashik'],
  Karnataka: ['Bengaluru Urban', 'Mysuru', 'Dharwad', 'Dakshina Kannada', 'Belagavi'],
  Delhi: ['New Delhi', 'Central Delhi', 'South Delhi', 'North Delhi', 'East Delhi', 'West Delhi'],
  'Tamil Nadu': ['Chennai', 'Coimbatore', 'Madurai'],
  'Uttar Pradesh': ['Lucknow', 'Kanpur Nagar', 'Prayagraj', 'Varanasi'],
  'West Bengal': ['Kolkata', 'Howrah', 'North 24 Parganas'],
  Telangana: ['Hyderabad', 'Rangareddy'],
  Gujarat: ['Ahmedabad', 'Surat', 'Vadodara'],
};
