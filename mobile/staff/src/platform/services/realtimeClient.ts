// Install the URL implementation before Supabase initializes, including on native iOS.
import 'react-native-url-polyfill/auto'
export { createClient } from '@supabase/supabase-js'
