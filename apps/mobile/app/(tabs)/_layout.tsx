import { Tabs } from 'expo-router';
import { type ColorValue, Text } from 'react-native';

const icon = (value: string) => ({ color }: { color: ColorValue }) => (
  <Text style={{ color, fontSize: 17 }}>{value}</Text>
);

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#087A45',
        tabBarInactiveTintColor: '#66756E',
        tabBarStyle: { height: 62, paddingTop: 6, paddingBottom: 8 },
      }}
    >
      <Tabs.Screen name="design" options={{ title: '코스 설계', tabBarIcon: icon('⌁'), tabBarButtonTestID: 'tab-design' }} />
      <Tabs.Screen name="community" options={{ title: '둘러보기', tabBarIcon: icon('◎'), tabBarButtonTestID: 'tab-community' }} />
      <Tabs.Screen name="saved" options={{ title: '저장', tabBarIcon: icon('◇'), tabBarButtonTestID: 'tab-saved' }} />
      <Tabs.Screen name="profile" options={{ title: '내 정보', tabBarIcon: icon('○'), tabBarButtonTestID: 'tab-profile' }} />
    </Tabs>
  );
}
