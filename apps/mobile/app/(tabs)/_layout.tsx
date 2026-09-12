import { Tabs } from 'expo-router';
import { type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '@/ui/Icon';

const icon = (value: IconName) => ({ color }: { color: ColorValue }) => (
  <Icon name={value} color={color} size={24} />
);

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#087A45',
        tabBarInactiveTintColor: '#66756E',
        tabBarStyle: { height: 62 + insets.bottom, paddingTop: 6, paddingBottom: 8 + insets.bottom },
      }}
    >
      <Tabs.Screen name="design" options={{ title: '설계', tabBarIcon: icon('route'), tabBarButtonTestID: 'tab-design' }} />
      <Tabs.Screen name="community" options={{ title: '둘러보기', tabBarIcon: icon('compass'), tabBarButtonTestID: 'tab-community' }} />
      <Tabs.Screen name="saved" options={{ title: '저장', tabBarIcon: icon('bookmark'), tabBarButtonTestID: 'tab-saved' }} />
      <Tabs.Screen name="profile" options={{ title: '내 정보', tabBarIcon: icon('user'), tabBarButtonTestID: 'tab-profile' }} />
    </Tabs>
  );
}
